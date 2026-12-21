import { useState, useEffect, useCallback, useRef, useMemo, useSyncExternalStore } from 'react';
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react';
import HomeButton from '../ui/HomeButton';
import CategoryIntro from '../ui/CategoryIntro';
import Crate, { ObjectGlyph } from './Crate';
import useVoice from '../../hooks/useVoice';
import useAudioFeedback from '../../hooks/useAudioFeedback';
import useChildSetting from '../../hooks/useChildSetting';
import useNoPageGestures from '../../hooks/useNoPageGestures';
import { useLocale } from '../../context/LocaleContext';
import { fixedLinePart } from '../../data/voiceLines';
import { itemPart } from '../../lib/voiceKeys';
import { preloadVoiceClips } from '../../lib/voice';
import { setScreenContext, track } from '../../lib/analytics';
import ownedByFocusedControl from '../../utils/ownedByFocusedControl';
import {
  additionObjects,
  additionSums,
  askSlug,
  answerSlug,
  LETS_COUNT_SLUG,
  DEFAULT_ADDITION_OBJECT,
  DEFAULT_ADDITION_MAX,
} from '../../data/addition';

// Addition by counting on. Each sum is one screen: two crates of objects
// with + between them, and an empty crate under = with a "?" for a label.
// Two ways through a sum, both always open (no mode switch):
//
// - The right arrow counts it FOR the child: press once and the objects
//   hop one at a time into the bottom crate — first from the left crate,
//   then the right — each one counted aloud as it lifts off and leaving a
//   faded ghost behind so the child can still see the 2 and the 3 inside
//   the 5. Ends on the answer line only — no praise, nothing was done.
// - The child drags the objects across himself, any one in any order.
//   Each is counted aloud as it LANDS; let go anywhere near the answer
//   crate and it's pulled in, let go elsewhere and it floats where it was
//   left, bobbing, to be picked up again. The last landing brings the
//   answer line AND praise — the only way to earn it. Pressing the arrow
//   part-way through counts the rest from where he got to (floating ones
//   included); that mixed finish gets no praise either.
//
// When the child sits idle on a question, a dotted arc from the next
// object to the answer crate shows what to do — until he has solved
// HINT_SOLVES sums by dragging, then never again.
//
// The "?" ticks up as objects land, and the next press brings the next
// sum — a random one, under a ceiling that climbs with exposure (see
// ceilingFor). Left mirrors right step for step (done → ask → previous
// done) through this visit's history; part-way through a sum it puts
// everything back first.
//
// Phases: ask → counting → done ('counting' also covers the beat after a
// dragged last object while its number is said). The board (a ref, see
// patch) holds where every object is: landed in the answer crate (`moved`,
// in landing order), floating, in the hand, being pulled in, or hopping.

const FLIGHT_MS = 1400; // one hop — slow enough to follow with the eyes
const MIN_STEP_MS = 1700; // never count faster than this, clip or no clip
const ABSORB_MS = 500; // quiet beat after the answer before "next" opens
const MAX_HOLD_MS = 10000; // a stuck clip must never brick the arrow
const HOP_LIFT = 0.6; // fraction of the object size the arc rises
const PULL_MS = 320; // a released object sliding into its answer cell
// The answer crate's pull zone: its box plus this fraction of the crate
// width on every side — toddlers let go a little early
const MAGNET = 0.4;
const GRAB_MIN_PX = 30; // grab radius floor, whatever the object's size
const IDLE_HINT_MS = 3000; // idle this long on a question → dotted arc
const HINT_SOLVES = 3; // dragged solves after which the hint retires
const DRAG_LIFT_SCALE = 1.2; // the object in the hand is a bit bigger

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Crate-centre spacing in crate widths (crate + symbol + gaps), for the
// shared-vanishing-point lean: outer crates in the row layout sit ±1 step
// from the centre one; the stacked layout has A and B a half step each
// side and the answer crate on the centre line.
const ROW_STEP = 1.45;
const STACK_STEP = 1.3;

// Landscape screens (tablets, laptops, phones on their side) put all three
// crates in one row — A + B = R reads left to right and the crates come out
// almost twice the size of the stacked layout; portrait stacks the answer
// crate under the sum.
const LANDSCAPE = '(orientation: landscape)';
const subscribeLandscape = (cb) => {
  const mq = window.matchMedia(LANDSCAPE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};
const useLandscape = () =>
  useSyncExternalStore(subscribeLandscape, () => window.matchMedia(LANDSCAPE).matches, () => false);

// Sums are drawn at random, under a ceiling on the total that climbs with
// exposure: 3 for a brand-new child (1+1, 1+2, 2+1 only), one step for
// every VIEWS_TO_MAX / 7 questions seen, the full 10 from VIEWS_TO_MAX
// views on. Views are counted per child (settings.additionViews) whenever
// a NEW question is shown — revisiting one with the back arrow doesn't
// count. The Home pill (up to 5 / 10) still caps the ceiling.
const CEILING_START = 3;
const CEILING_MAX = 10;
const VIEWS_TO_MAX = 50;
const ceilingFor = (views) =>
  Math.min(
    CEILING_MAX,
    CEILING_START + Math.floor((views * (CEILING_MAX - CEILING_START)) / VIEWS_TO_MAX)
  );

// Never the same sum as any of the last few — unless the ceiling leaves no
// other choice (a ceiling of 3 has only three sums)
const RECENT = 3;
const pickSum = (pool, maxTotal, recentIds) => {
  const fits = pool.filter((s) => s.sum <= maxTotal);
  const fresh = fits.filter((s) => !recentIds.includes(s.id));
  const from = fresh.length ? fresh : fits;
  return from[Math.floor(Math.random() * from.length)];
};

// Objects are named by their home cell: 'A:0'..'A:a-1', 'B:0'..'B:b-1'.
// This is also the arrow's counting order; the result crate 'R' fills its
// cells in landing order, whatever order they arrive in.
const orderOf = (a, b) => [
  ...Array.from({ length: a }, (_, i) => `A:${i}`),
  ...Array.from({ length: b }, (_, i) => `B:${i}`),
];

const emptyBoard = () => ({
  moved: [], // ids landed in the answer crate, in landing order
  floating: {}, // id → { x, y, size } (scene px, top-left) — let go mid-air
  pulls: [], // { id, from, to, key } — released over the crate, sliding in
  drag: null, // { id, pointerId, x, y, size, gx, gy } — in the hand
  flying: null, // { id, k, from, to } — the arrow's count, mid-hop
});

const without = (obj, key) => {
  const { [key]: _, ...rest } = obj;
  return rest;
};

const centerOf = (r) => ({ x: r.x + r.size / 2, y: r.y + r.size / 2 });

const AdditionPage = () => {
  const { t, locale } = useLocale();
  const row = useLandscape();
  const { speak, cancel } = useVoice();
  const { playPositive } = useAudioFeedback();
  const [maxSetting] = useChildSetting('additionMax', DEFAULT_ADDITION_MAX);
  const [objectKey] = useChildSetting('additionObject', DEFAULT_ADDITION_OBJECT);
  const object = additionObjects[objectKey] ?? additionObjects[DEFAULT_ADDITION_OBJECT];
  const max = Number(maxSetting) || Number(DEFAULT_ADDITION_MAX);
  const [viewsRaw, setViews] = useChildSetting('additionViews', 0);
  const views = Number(viewsRaw) || 0;
  const [dragSolvesRaw, setDragSolves] = useChildSetting('additionDragSolves', 0);
  const dragSolves = Number(dragSolvesRaw) || 0;
  const hintsOn = dragSolves < HINT_SOLVES;
  useNoPageGestures();
  const effectiveMax = Math.min(max, ceilingFor(views));
  const pool = useMemo(() => additionSums(CEILING_MAX), []);

  // What this visit has shown so far, in order: back walks it, forward
  // past its end draws a new random sum
  const [history, setHistory] = useState(() => [pickSum(pool, effectiveMax, [])]);
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState('ask');
  // The board lives in a ref so the count loop, pointer handlers and pull
  // timers always see the latest positions; patch() re-renders
  const boardRef = useRef(emptyBoard());
  const [, setBoardVersion] = useState(0);
  const patch = useCallback((p) => {
    const cur = boardRef.current;
    boardRef.current = { ...cur, ...(typeof p === 'function' ? p(cur) : p) };
    setBoardVersion((v) => v + 1);
  }, []);
  const [near, setNear] = useState(false); // in-hand object over the pull zone
  const nearRef = useRef(false);
  const dragElRef = useRef(null);
  const resultBoxRef = useRef(null);
  const pullKeyRef = useRef(0);
  const [hint, setHint] = useState(null); // { id, from, to } scene centres
  const [idleTick, setIdleTick] = useState(0);
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  // Forward is closed while a line is still playing (and for the absorb
  // beat after the answer) — the child hears every question and answer
  // through. Left stays open: back is a correction. Ref for the key
  // handler, state for the button's look.
  const [isBusy, setIsBusy] = useState(false);
  const busyRef = useRef(false);
  const [introState, setIntroState] = useState('intro');

  const problem = history[Math.min(index, history.length - 1)];
  const { a, b, sum } = problem;
  const order = useMemo(() => orderOf(a, b), [a, b]);

  // Every in-flight sequence checks this token; any navigation bumps it
  const runTokenRef = useRef(0);
  const sceneRef = useRef(null);
  const cellEls = useRef(new Map());
  const cooldownTimerRef = useRef(null);
  const isCoolingDownRef = useRef(false);

  const reduceMotion = useMemo(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    []
  );

  useEffect(() => {
    setScreenContext({ category: 'addition', mode: 'learn' });
    return () => setScreenContext({ mode: null });
  }, []);

  // Warm every clip this session can say: "Let's count!" and the counting
  // numbers first, then the questions and answers in session order — in
  // small batches, because ~100 fetches at once trip the bucket's rate
  // limit (429) and a limited clip falls back to TTS.
  useEffect(() => {
    let cancelled = false;
    const parts = [
      fixedLinePart(LETS_COUNT_SLUG),
      ...Array.from({ length: max }, (_, i) => itemPart(String(i + 1))),
      ...pool
        .filter((s) => s.sum <= max)
        .flatMap((s) => [
          fixedLinePart(askSlug(s.a, s.b)),
          fixedLinePart(answerSlug(s.a, s.b)),
        ]),
    ];
    (async () => {
      for (let i = 0; i < parts.length && !cancelled; i += 8) {
        await preloadVoiceClips(parts.slice(i, i + 8));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pool, max, locale]);

  // The first question lands as the intro's window opens — fired from the
  // reveal's own callbacks (not an effect), through a ref so the reveal
  // timer never restarts when the callback's deps move
  const startRef = useRef(() => {});
  const startedRef = useRef(false);
  const finishReveal = () => {
    setIntroState('done');
    if (startedRef.current) return;
    startedRef.current = true;
    startRef.current();
  };
  const beginReveal = () => (reduceMotion ? finishReveal() : setIntroState('revealing'));
  useEffect(() => {
    if (introState !== 'revealing') return;
    const timer = setTimeout(finishReveal, 750);
    return () => clearTimeout(timer);
  }, [introState]);

  const stop = useCallback(() => {
    runTokenRef.current += 1;
    cancel();
    busyRef.current = false;
    setIsBusy(false);
  }, [cancel]);

  // Close forward until `promise` settles (capped), unless something else
  // has taken over in the meantime — then that owner clears the hold
  const hold = useCallback(async (promise) => {
    const token = runTokenRef.current;
    busyRef.current = true;
    setIsBusy(true);
    await Promise.race([promise, wait(MAX_HOLD_MS)]);
    if (runTokenRef.current !== token) return;
    busyRef.current = false;
    setIsBusy(false);
  }, []);

  useEffect(() => () => clearTimeout(cooldownTimerRef.current), []);

  // ---- arriving at a state (and saying its line) ---------------------

  // countView: a question shown for the first time this visit advances the
  // child's exposure count (and so, eventually, the ceiling)
  const arriveAsk = useCallback(
    (p, i, { countView }) => {
      stop();
      setIndex(i);
      setPhase('ask');
      patch(emptyBoard());
      nearRef.current = false;
      setNear(false);
      setHint(null);
      if (countView) setViews(views + 1);
      hold(speak(fixedLinePart(askSlug(p.a, p.b))));
    },
    [speak, stop, hold, views, setViews, patch]
  );

  // celebrate: praise after the answer — only when the child moved every
  // object himself
  const arriveDone = useCallback(
    (p, i, { celebrate }) => {
      stop();
      const token = runTokenRef.current;
      setIndex(i);
      setPhase('done');
      patch({ ...emptyBoard(), moved: orderOf(p.a, p.b) });
      nearRef.current = false;
      setNear(false);
      setHint(null);
      hold(
        (async () => {
          await speak(fixedLinePart(answerSlug(p.a, p.b)));
          if (runTokenRef.current !== token) return;
          if (celebrate) await playPositive();
          if (runTokenRef.current !== token) return;
          // let the answer sink in before the next sum can be taken
          await wait(ABSORB_MS);
        })()
      );
    },
    [speak, stop, hold, playPositive, patch]
  );

  // Draw a fresh sum under the current ceiling and move to it
  const nextSum = useCallback(() => {
    const recent = history.slice(-RECENT).map((s) => s.id);
    const s = pickSum(pool, effectiveMax, recent);
    const nextHistory = [...history, s];
    setHistory(nextHistory);
    arriveAsk(s, nextHistory.length - 1, { countView: true });
  }, [history, pool, effectiveMax, arriveAsk]);

  useEffect(() => {
    startRef.current = () => arriveAsk(history[0], 0, { countView: true });
  }, [arriveAsk, history]);

  // ---- the count ------------------------------------------------------

  // Measures a crate cell in scene coordinates for the flying layer
  const measure = (crate, i) => {
    const el = cellEls.current.get(`${crate}:${i}`);
    const scene = sceneRef.current;
    if (!el || !scene) return null;
    const r = el.getBoundingClientRect();
    const s = scene.getBoundingClientRect();
    return { x: r.left - s.left, y: r.top - s.top, size: r.width };
  };

  const measureId = (id) => {
    const [crate, cell] = id.split(':');
    return measure(crate, Number(cell));
  };

  // mode: 'drag' (every object moved by the child — the only praised
  // finish), 'mixed' (he started, the arrow finished) or 'auto'
  const finish = useCallback(
    (mode) => {
      track('addition_solved', { item: problem.id, meta: { max: effectiveMax, views, mode } });
      if (mode === 'drag') setDragSolves(dragSolves + 1);
      arriveDone(problem, index, { celebrate: mode === 'drag' });
    },
    [problem, effectiveMax, views, dragSolves, setDragSolves, arriveDone, index]
  );

  const runCount = useCallback(async () => {
    // Whatever the child has started stays put: pulled-in objects count as
    // landed, the one in his hand floats where it is
    const bd = boardRef.current;
    const committed = [...bd.moved, ...bd.pulls.map((p) => p.id)];
    const floating = bd.drag
      ? { ...bd.floating, [bd.drag.id]: { x: bd.drag.x, y: bd.drag.y, size: bd.drag.size } }
      : bd.floating;
    stop();
    const token = runTokenRef.current;
    const alive = () => runTokenRef.current === token;
    setPhase('counting');
    patch({ ...emptyBoard(), moved: committed, floating });
    nearRef.current = false;
    setNear(false);
    setHint(null);
    const mode = committed.length > 0 ? 'mixed' : 'auto';
    // "Let's count!" opens a count from one; part-way, just carry on
    if (committed.length === 0) {
      await speak(fixedLinePart(LETS_COUNT_SLUG));
      if (!alive()) return;
    }
    for (const id of order.filter((o) => !committed.includes(o))) {
      const k = boardRef.current.moved.length + 1;
      const from = boardRef.current.floating[id] ?? measureId(id);
      const to = measure('R', k - 1);
      const stepStarted = Date.now();
      // Lift off and count in the same breath; the number is the moment
      // the object leaves its crate, not when it lands
      patch((cur) => ({ floating: without(cur.floating, id), flying: { id, k, from, to } }));
      const spoken = speak(itemPart(String(k)));
      await wait(reduceMotion ? 0 : FLIGHT_MS);
      if (!alive()) return;
      patch((cur) => ({ moved: [...cur.moved, id], flying: null }));
      await spoken;
      if (!alive()) return;
      await wait(Math.max(0, MIN_STEP_MS - (Date.now() - stepStarted)));
      if (!alive()) return;
    }
    finish(mode);
    // measureId/measure read refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, speak, stop, reduceMotion, patch, finish]);

  // ---- dragging -------------------------------------------------------

  const scenePoint = (e) => {
    const s = sceneRef.current.getBoundingClientRect();
    return { x: e.clientX - s.left, y: e.clientY - s.top };
  };

  // Is the in-hand object's centre inside the answer crate's pull zone?
  const inPullZone = (d) => {
    const box = resultBoxRef.current;
    const scene = sceneRef.current;
    if (!box || !scene) return false;
    const r = box.getBoundingClientRect();
    const s = scene.getBoundingClientRect();
    const m = r.width * MAGNET;
    const c = centerOf(d);
    return (
      c.x > r.left - s.left - m &&
      c.x < r.right - s.left + m &&
      c.y > r.top - s.top - m &&
      c.y < r.bottom - s.top + m
    );
  };

  // The object nearest the finger, within a generous radius — the glyphs
  // are small for a toddler's fingertip, so the grab area is bigger
  const hitTest = (p) => {
    const bd = boardRef.current;
    let best = null;
    let bestD = Infinity;
    for (const id of order) {
      let rect = bd.floating[id];
      if (!rect) {
        if (isAway(id)) continue;
        rect = measureId(id);
      }
      if (!rect) continue;
      const c = centerOf(rect);
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d < Math.max(rect.size * 0.75, GRAB_MIN_PX) && d < bestD) {
        best = { id, rect };
        bestD = d;
      }
    }
    return best;
  };

  const land = (id) => {
    patch((cur) => ({ pulls: cur.pulls.filter((p) => p.id !== id), moved: [...cur.moved, id] }));
    const k = boardRef.current.moved.length;
    // a landing takes over from any line still playing (its promise never
    // settles once cut off) — reopen the arrow so he can hand over to it
    busyRef.current = false;
    setIsBusy(false);
    setIdleTick((t) => t + 1);
    if (k < sum) {
      speak(itemPart(String(k)));
      return;
    }
    // The last one: say its number, then the answer and the praise
    setPhase('counting');
    const token = runTokenRef.current;
    (async () => {
      await speak(itemPart(String(k)));
      if (runTokenRef.current === token) finish('drag');
    })();
  };

  const onPointerDown = (e) => {
    if (phase !== 'ask' || introState !== 'done' || boardRef.current.drag) return;
    if (e.button > 0 || e.target.closest('button')) return;
    const p = scenePoint(e);
    const hit = hitTest(p);
    if (!hit) return;
    e.preventDefault();
    sceneRef.current.setPointerCapture?.(e.pointerId);
    setHint(null);
    setIdleTick((t) => t + 1);
    const { id, rect } = hit;
    patch((cur) => ({
      floating: without(cur.floating, id),
      drag: { id, pointerId: e.pointerId, x: rect.x, y: rect.y, size: rect.size, gx: p.x - rect.x, gy: p.y - rect.y },
    }));
  };

  const onPointerMove = (e) => {
    const d = boardRef.current.drag;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = scenePoint(e);
    // follows the finger straight — no render per move, just the transform
    d.x = p.x - d.gx;
    d.y = p.y - d.gy;
    if (dragElRef.current) dragElRef.current.style.transform = `translate(${d.x}px, ${d.y}px)`;
    const isNear = inPullZone(d);
    if (isNear !== nearRef.current) {
      nearRef.current = isNear;
      setNear(isNear);
    }
  };

  const onPointerUp = (e) => {
    const d = boardRef.current.drag;
    if (!d || d.pointerId !== e.pointerId) return;
    nearRef.current = false;
    setNear(false);
    setIdleTick((t) => t + 1);
    const from = { x: d.x, y: d.y, size: d.size };
    if (inPullZone(d)) {
      // into the next free answer cell, with a short slide
      const bd = boardRef.current;
      const to = measure('R', bd.moved.length + bd.pulls.length);
      const key = (pullKeyRef.current += 1);
      patch({ drag: null, pulls: [...bd.pulls, { id: d.id, from, to, key }] });
      const token = runTokenRef.current;
      setTimeout(() => {
        if (runTokenRef.current === token) land(d.id);
      }, reduceMotion ? 0 : PULL_MS);
      return;
    }
    // let go elsewhere: it stays in the air where it was left, kept on
    // the scene so it can always be picked up again
    const s = sceneRef.current.getBoundingClientRect();
    const x = Math.min(Math.max(0, d.x), s.width - d.size);
    const y = Math.min(Math.max(0, d.y), s.height - d.size);
    patch((cur) => ({ drag: null, floating: { ...cur.floating, [d.id]: { x, y, size: d.size } } }));
  };

  // ---- the idle hint --------------------------------------------------

  // Idle on a question (after its line) → a dotted arc from the next
  // object to the next answer cell; any touch clears it and restarts the
  // wait. Retired once the child has solved HINT_SOLVES sums by dragging.
  useEffect(() => {
    if (!hintsOn || introState !== 'done' || phase !== 'ask' || isBusy) return;
    const timer = setTimeout(() => {
      const bd = boardRef.current;
      if (bd.drag || bd.pulls.length) return;
      const id = order.find((o) => !bd.moved.includes(o));
      if (!id) return;
      const from = bd.floating[id] ?? measureId(id);
      const to = measure('R', bd.moved.length);
      if (from && to) setHint({ id, from: centerOf(from), to: centerOf(to) });
    }, IDLE_HINT_MS);
    return () => clearTimeout(timer);
    // measureId/measure read refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hintsOn, introState, phase, isBusy, idleTick, order]);

  // ---- navigation -----------------------------------------------------

  const startCooldown = useCallback(() => {
    isCoolingDownRef.current = true;
    setIsCoolingDown(true);
    clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = setTimeout(() => {
      isCoolingDownRef.current = false;
      setIsCoolingDown(false);
    }, 1000);
  }, []);

  const goNext = useCallback(() => {
    if (phase === 'counting' || busyRef.current || isCoolingDownRef.current) return;
    startCooldown();
    if (phase === 'ask') {
      runCount();
    } else if (index + 1 < history.length) {
      // walked back earlier — forward retraces before drawing anew
      arriveAsk(history[index + 1], index + 1, { countView: false });
    } else {
      // no sticker here: stickers are for tests, and this lesson has none
      nextSum();
    }
  }, [phase, index, history, runCount, arriveAsk, nextSum, startCooldown]);

  // Back is a correction, so it skips the cooldown (same rule as the other
  // learn views). Mid-count — or part-way through dragging — it puts
  // everything back and asks again.
  const goPrev = useCallback(() => {
    const bd = boardRef.current;
    const started =
      bd.moved.length > 0 || bd.pulls.length > 0 || bd.drag || Object.keys(bd.floating).length > 0;
    if (phase === 'counting' || phase === 'done' || started) {
      arriveAsk(history[index], index, { countView: false });
    } else if (index > 0) {
      arriveDone(history[index - 1], index - 1, { celebrate: false });
    }
  }, [phase, index, history, arriveAsk, arriveDone]);

  const repeat = useCallback(() => {
    if (phase === 'ask') speak(fixedLinePart(askSlug(a, b)));
    else if (phase === 'done') speak(fixedLinePart(answerSlug(a, b)));
  }, [phase, a, b, speak]);

  useEffect(() => {
    const onKey = (e) => {
      if (introState !== 'done' || e.repeat || ownedByFocusedControl(e)) return;
      if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        repeat();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, repeat, introState]);

  // ---- render ---------------------------------------------------------

  const board = boardRef.current;
  const { flying, drag } = board;
  const landed = board.moved.length;
  // away from its home cell, which then shows the faded ghost
  function isAway(id) {
    const bd = boardRef.current;
    return (
      bd.moved.includes(id) ||
      Boolean(bd.floating[id]) ||
      bd.drag?.id === id ||
      bd.flying?.id === id ||
      bd.pulls.some((p) => p.id === id)
    );
  }
  const cellsA = Array.from({ length: a }, (_, i) => (isAway(`A:${i}`) ? 'ghost' : 'solid'));
  const cellsB = Array.from({ length: b }, (_, i) => (isAway(`B:${i}`) ? 'ghost' : 'solid'));
  const cellsR = Array.from({ length: landed }, () => 'solid');
  const activeCrate = flying ? flying.id[0] : null;
  // the hint wiggles its object at home (or in the air, if it floats)
  const wiggleIn = (crate) =>
    hint && hint.id[0] === crate && !board.floating[hint.id] ? Number(hint.id.slice(2)) : undefined;

  const resultLabel = phase === 'done' ? sum : landed > 0 ? landed : '?';
  const resultLabelClass =
    phase === 'done'
      ? 'text-emerald-600 addition-pop-in'
      : landed > 0
        ? 'text-emerald-600 addition-pop-in'
        : 'text-gray-400';

  const onCell = (crate) => (i, el) => {
    if (el) cellEls.current.set(`${crate}:${i}`, el);
    else cellEls.current.delete(`${crate}:${i}`);
  };

  const symbolClass =
    'font-black text-gray-400 leading-none text-[calc(var(--crate-w)*0.38)] pb-[calc(var(--crate-w)*0.3+0.5rem)] select-none';
  const hintText =
    phase === 'counting'
      ? t('addition.hintCounting')
      : phase === 'done'
        ? t('addition.hintDone')
        : t('addition.hintAsk');

  const introTiles = useMemo(
    () => [
      { emoji: `${object.emoji}${object.emoji}` },
      { emoji: '➕' },
      { emoji: `${object.emoji}${object.emoji}${object.emoji}` },
      { emoji: '🟰' },
      { emoji: '5' },
    ],
    [object]
  );

  return (
    <div className="h-full relative">
      {introState !== 'done' && (
        <CategoryIntro
          categoryKey="addition"
          title={t('cat.addition')}
          emoji="➕"
          tiles={introTiles}
          onReveal={beginReveal}
        />
      )}
      <div
        className="h-full bg-gradient-to-br from-sky-50 via-teal-50 to-emerald-50 flex flex-col overflow-hidden relative"
        style={
          introState === 'intro'
            ? { clipPath: 'circle(0% at 50% 50%)' }
            : introState === 'revealing'
              ? { clipPath: 'circle(75% at 50% 50%)', transition: 'clip-path 700ms ease-in-out' }
              : undefined
        }
      >
        <div className="bg-white shadow-sm border-b border-gray-100 p-3 md:p-4">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <HomeButton />
              <h1 className="text-2xl font-bold text-gray-800">{t('cat.addition')}</h1>
            </div>
            <button
              onClick={repeat}
              className="p-3 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
              aria-label="Say it again"
            >
              <Volume2 size={24} />
            </button>
          </div>
        </div>

        {/* The scene. --crate-w budgets three crates plus labels into the
            height (stacked) or the width (phone landscape: one row). */}
        <div
          ref={sceneRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onLostPointerCapture={onPointerUp}
          className="relative flex-1 min-h-0 flex flex-col items-center justify-center gap-1 md:gap-3 px-4 pb-16 touch-none select-none"
          style={{
            '--crate-w': row
              ? 'min(24rem, calc((100vw - 8rem) / 4.4), calc((100vh - 12rem) / 1.45))'
              : 'min(36vw, 20rem, calc((100vh - 13rem) / 3.4))',
          }}
        >
          <div className="flex items-end justify-center gap-3 md:gap-6">
            <Crate
              cells={cellsA}
              object={object}
              onCell={onCell('A')}
              offset={row ? -ROW_STEP : -STACK_STEP / 2}
              highlight={activeCrate === 'A'}
              wiggle={wiggleIn('A')}
              label={a}
              labelClassName="text-orange-500"
            />
            <div className={symbolClass} aria-hidden="true">+</div>
            <Crate
              cells={cellsB}
              object={object}
              onCell={onCell('B')}
              offset={row ? 0 : STACK_STEP / 2}
              highlight={activeCrate === 'B'}
              wiggle={wiggleIn('B')}
              label={b}
              labelClassName="text-sky-500"
            />
            {row && (
              <>
                <div className={symbolClass} aria-hidden="true">=</div>
                <ResultCrate
                  cells={cellsR}
                  object={object}
                  onCell={onCell('R')}
                  offset={ROW_STEP}
                  boxRef={resultBoxRef}
                  waiting={Boolean(drag)}
                  near={near}
                  done={phase === 'done'}
                  label={resultLabel}
                  labelClassName={resultLabelClass}
                  onTap={repeat}
                />
              </>
            )}
          </div>
          {!row && (
            <>
              <div className="font-black text-gray-400 leading-none text-[calc(var(--crate-w)*0.38)] select-none" aria-hidden="true">
                =
              </div>
              <ResultCrate
                cells={cellsR}
                object={object}
                onCell={onCell('R')}
                boxRef={resultBoxRef}
                waiting={Boolean(drag)}
                near={near}
                done={phase === 'done'}
                label={resultLabel}
                labelClassName={resultLabelClass}
                onTap={repeat}
              />
            </>
          )}

          {/* The object in the air, above every crate */}
          {flying?.from && flying?.to && !reduceMotion && (
            <Flyer key={flying.k} from={flying.from} to={flying.to} object={object} />
          )}
          {!reduceMotion &&
            board.pulls.map(
              (p) =>
                p.to && (
                  <Flyer key={`pull-${p.key}`} from={p.from} to={p.to} object={object} ms={PULL_MS} lift={0} />
                )
            )}

          {/* Let go mid-air: they stay where they were left, bobbing */}
          {Object.entries(board.floating).map(([id, f]) => (
            <div
              key={id}
              className="absolute left-0 top-0 z-20 flex items-center justify-center cursor-grab"
              style={{ width: f.size, height: f.size, fontSize: f.size, transform: `translate(${f.x}px, ${f.y}px)` }}
              aria-hidden="true"
            >
              <span className={`flex items-center justify-center w-full h-full ${hint?.id === id ? 'addition-wiggle' : 'addition-bob'}`}>
                <ObjectGlyph object={object} />
              </span>
            </div>
          ))}

          {/* In the hand — moved by onPointerMove straight on the element */}
          {drag && (
            <div
              ref={dragElRef}
              className="absolute left-0 top-0 z-30 pointer-events-none"
              style={{ width: drag.size, height: drag.size, fontSize: drag.size, transform: `translate(${drag.x}px, ${drag.y}px)` }}
              aria-hidden="true"
            >
              <span
                className="flex items-center justify-center w-full h-full drop-shadow-xl"
                style={{ transform: `scale(${DRAG_LIFT_SCALE})` }}
              >
                <ObjectGlyph object={object} />
              </span>
            </div>
          )}

          {hint && <HintArc from={hint.from} to={hint.to} />}

          <div className="absolute inset-x-0 bottom-10 md:bottom-auto md:top-1/2 md:-translate-y-1/2 flex justify-between px-1 md:px-6 pointer-events-none">
            <button
              onClick={goPrev}
              className="pointer-events-auto p-3 md:p-4 rounded-full opacity-70 md:opacity-40 hover:opacity-100 hover:bg-white/60 motion-safe:active:scale-95 active:opacity-100 transition-all"
              aria-label="Back"
            >
              <ChevronLeft size={44} className="text-gray-500" />
            </button>
            <button
              onClick={goNext}
              disabled={isCoolingDown || isBusy || phase === 'counting'}
              className={`pointer-events-auto p-3 md:p-4 rounded-full transition-all ${
                isCoolingDown || isBusy || phase === 'counting'
                  ? 'opacity-15 cursor-not-allowed'
                  : 'opacity-70 md:opacity-40 hover:opacity-100 hover:bg-white/60 motion-safe:active:scale-95 active:opacity-100'
              }`}
              aria-label="Next"
            >
              <ChevronRight size={44} className="text-gray-500" />
            </button>
          </div>

          <div className="absolute bottom-3 text-xs md:text-sm text-gray-400">{hintText}</div>
        </div>
      </div>
    </div>
  );
};

// The answer crate: tappable to hear the line again, sparkles once solved.
// While an object is in the hand it glows (waiting), brighter once the
// object is close enough to be pulled in (near) — the target is the guide,
// no line on screen during a drag.
const ResultCrate = ({
  cells,
  object,
  onCell,
  offset = 0,
  boxRef,
  waiting,
  near,
  done,
  label,
  labelClassName,
  onTap,
}) => (
  <button
    ref={boxRef}
    type="button"
    onClick={onTap}
    className={`relative cursor-pointer focus:outline-none ${near ? 'addition-crate-near' : ''}`}
    aria-label="Say it again"
  >
    <Crate
      cells={cells}
      object={object}
      onCell={onCell}
      offset={offset}
      highlight={done || (waiting && !near)}
      label={label}
      labelClassName={labelClassName}
    />
    {done && (
      <span className="absolute inset-0 pointer-events-none" aria-hidden="true">
        <span className="addition-sparkle absolute -top-2 left-2 text-[calc(var(--crate-w)*0.18)]">✨</span>
        <span className="addition-sparkle absolute top-1 right-0 text-[calc(var(--crate-w)*0.22)]" style={{ animationDelay: '150ms' }}>✨</span>
        <span className="addition-sparkle absolute top-1/3 -left-3 text-[calc(var(--crate-w)*0.16)]" style={{ animationDelay: '300ms' }}>✨</span>
      </span>
    )}
  </button>
);

// One object mid-hop, from its crate cell to its result cell (scene
// coordinates). Web Animations so the arc starts the instant it mounts —
// no first-frame race with a CSS transition.
const Flyer = ({ from, to, object, ms = FLIGHT_MS, lift = HOP_LIFT }) => {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The element is sized like its landing cell; position by centers so
    // the take-off scale (front row vs back row cells differ) stays put
    const fx = from.x + from.size / 2 - to.size / 2;
    const fy = from.y + from.size / 2 - to.size / 2;
    const midX = (fx + to.x) / 2;
    const midY = lift ? Math.min(fy, to.y) - to.size * lift : (fy + to.y) / 2;
    const midScale = lift ? 1.15 : (from.size / to.size + 1) / 2;
    const anim = el.animate(
      [
        { transform: `translate(${fx}px, ${fy}px) scale(${from.size / to.size})` },
        { transform: `translate(${midX}px, ${midY}px) scale(${midScale})`, offset: 0.5 },
        { transform: `translate(${to.x}px, ${to.y}px) scale(1)` },
      ],
      { duration: ms, easing: lift ? 'ease-in-out' : 'ease-out', fill: 'forwards' }
    );
    return () => anim.cancel();
  }, [from, to, ms, lift]);
  return (
    <div
      ref={ref}
      className="absolute left-0 top-0 z-20 flex items-center justify-center pointer-events-none drop-shadow-lg"
      style={{
        width: to.size,
        height: to.size,
        fontSize: to.size,
        transform: `translate(${from.x + from.size / 2 - to.size / 2}px, ${from.y + from.size / 2 - to.size / 2}px)`,
      }}
      aria-hidden="true"
    >
      <ObjectGlyph object={object} />
    </div>
  );
};

// The idle hint: soft dots marching along an arc from the next object to
// the answer cell it should go to, with a pulsing ring on the target. The
// arc bows upward (sideways for a straight drop) so it reads as "carry it
// over there", not a line to trace.
const HintArc = ({ from, to }) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  let nx = -dy / len;
  let ny = dx / len;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const bow = len * 0.28;
  const cx = (from.x + to.x) / 2 + nx * bow;
  const cy = (from.y + to.y) / 2 + ny * bow;
  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none z-10 overflow-visible addition-hint" aria-hidden="true">
      <path
        d={`M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`}
        fill="none"
        stroke="#14b8a6"
        strokeOpacity="0.75"
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray="0.1 16"
        className="addition-hint-dots"
      />
      <circle cx={to.x} cy={to.y} r="22" fill="none" stroke="#14b8a6" strokeWidth="4" className="addition-hint-ring" />
    </svg>
  );
};

export default AdditionPage;
