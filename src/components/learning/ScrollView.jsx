import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Volume2, Play, Square } from 'lucide-react';
import useVoice from '../../hooks/useVoice';
import useWordCase from '../../hooks/useWordCase';
import { recordingCategoryFor } from '../../lib/recordings';
import { useLocale } from '../../context/LocaleContext';
import preloadImages from '../../utils/preloadImages';
import ItemMedia from '../ui/ItemMedia';
import FilmPlayer from '../ui/FilmPlayer';
import CountingFrames from '../ui/CountingFrames';
import { SolidViewer } from '../ui/Solid3D';
import useShortViewport from '../../hooks/useShortViewport';
import ownedByFocusedControl from '../../utils/ownedByFocusedControl';
import nextBgColor from '../../utils/nextBgColor';
import { pickForArrival, recordShown, variantList, withVariant } from '../../lib/variantHistory';
import { track } from '../../lib/analytics';
import { itemPart, spellPart, spelledPart } from '../../lib/voiceKeys';
import { preloadVoiceClips, hasVoiceClip } from '../../lib/voice';
import useVerticalSwipe from '../../hooks/useVerticalSwipe';

// No yellow here: these back white text, and white on #f1c40f is ~1.6:1
const bgColors = [
  '#e74c3c', '#8e44ad', '#3498db', '#1abc9c',
  '#e67e22', '#2ecc71', '#ff0066', '#34495e',
];

// Spelling a word aloud. Best is the word's own spelled/<word> clip — the
// voice spelling it in one breath. Words without one are joined from the
// neutral spell/<letter> clips (cut from a single take so any sequence
// sounds like one voice; they play end to end, ~0.6s a letter). Locales
// without that set use their Alphabets clips, which carry long silent
// tails and so run on a fixed beat instead.
const SPELL_CADENCE_MS = 550;
const spellingParts = (item) => {
  const word = item?.onset ? `${item.onset}${item.rime}` : String(item?.name ?? '');
  const whole = spelledPart(item?.enName ?? word);
  if (hasVoiceClip(whole.key)) return [whole];
  return (word.match(/\p{L}/gu) || []).map((ch) => {
    const part = spellPart(ch);
    return hasVoiceClip(part.key) ? part : itemPart(ch.toUpperCase());
  });
};
const spellPacing = (parts) =>
  parts.some((p) => p.key.startsWith('items/')) ? { cadence: SPELL_CADENCE_MS } : {};

// Sets whose sequence IS the lesson: never shuffled. My Day runs wake-up
// to sleep in the order the child's day actually goes; the Human Body films
// build on each other (food → blood → brain).
const orderedCategories = ['alphabets', 'numbers', 'concepts-routine', 'science-body'];

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const ScrollView = ({ items, category, objectIcons, shapeColor, objectType, holdIntro = false, onAutoplayComplete }) => {
  const displayItems = useMemo(
    () => orderedCategories.includes(category) ? items : shuffle(items),
    [items, category]
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  // Counts arrivals (every index change) so multi-example items re-pick each
  // time they come round; the first arrival keeps CategoryPage's pick
  const [arrival, setArrival] = useState(0);
  const [mountId] = useState(() => Math.random().toString(36).slice(2));
  const [bgColor, setBgColor] = useState('#2c3e50');
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  const [isAutoplay, setIsAutoplay] = useState(false);
  // Word-first reveal: phonics words with images show the word alone while
  // its letters are spelled aloud ("B… E… D") — the child ties each letter
  // to its name and gets a beat to read the word — then the right arrow
  // brings the picture and the spoken word in together.
  const [revealed, setRevealed] = useState(false);
  // Parent-recorded syllables for the admin, ElevenLabs clips elsewhere,
  // browser TTS as the last resort (2-letter syllables stay TTS by design)
  const { speak, speakItem, cancel: cancelVoice } = useVoice(recordingCategoryFor(category));
  const { t, locale } = useLocale();
  const caseClass = useWordCase();
  const hasInteracted = useRef(false);
  const prevIndexRef = useRef(currentIndex);
  const isCoolingDownRef = useRef(false);
  const cooldownTimerRef = useRef(null);

  const currentItem = displayItems[currentIndex];
  // currentItem with this arrival's example resolved — media only; names
  // and speech don't depend on the pick
  // Up/Down flip through the item's other examples (its `images` or
  // `videos` list); the flip belongs to one arrival, so moving on and coming
  // back starts from a fresh pick again
  const [variantFlip, setVariantFlip] = useState({ arrival: -1, index: 0 });
  const shownItem = useMemo(() => {
    if (variantFlip.arrival === arrival) return withVariant(currentItem, variantFlip.index);
    return arrival === 0 ? currentItem : pickForArrival(currentItem, `${mountId}:${arrival}`);
  }, [currentItem, arrival, mountId, variantFlip]);
  useEffect(() => {
    if (shownItem) recordShown(shownItem);
  }, [shownItem]);

  // Warm the next item's image so a reveal never shows an empty slot
  useEffect(() => {
    const next = displayItems[(currentIndex + 1) % displayItems.length];
    if (next?.image) preloadImages([next.image]);
  }, [currentIndex, displayItems]);
  const isRevealCategory = Boolean(
    category?.startsWith('phonics-') &&
      (displayItems[0]?.image || displayItems[0]?.video)
  );

  // Explainer films (Science): one silent picture plus a narration track
  // per language, so an item only has a film in the languages it has been
  // narrated in. The arrival still says the item's name over the poster;
  // the right arrow (or a tap) then plays the film, and the arrow after
  // that moves on — the same two-step the word reveal uses. The run is
  // keyed by index, so landing on another item starts from its poster with
  // no reset effect.
  const filmAudio = currentItem?.film?.narration?.[locale] ?? null;
  const film = filmAudio ? currentItem.film.video : null;
  const [filmRun, setFilmRun] = useState({ index: -1, state: 'idle' });
  const filmStarted = Boolean(film) && filmRun.index === currentIndex;
  const filmState = filmStarted ? filmRun.state : 'idle';
  const resetFilm = useCallback(() => setFilmRun({ index: -1, state: 'idle' }), []);

  const speakCurrent = useCallback((options) => {
    if (currentItem) {
      speakItem(currentItem, options);
    }
  }, [currentItem, speakItem]);

  // The word-only step of a reveal category: letters, never the word itself
  const spellParts = useMemo(
    () => (isRevealCategory ? spellingParts(currentItem) : []),
    [isRevealCategory, currentItem]
  );
  const speakSpelling = useCallback(
    (options) => speak(spellParts, { ...spellPacing(spellParts), ...options }),
    [speak, spellParts]
  );
  // Warm every word's letters up front so the first spelling isn't staggered
  // by a fetch per letter
  useEffect(() => {
    if (isRevealCategory) preloadVoiceClips(displayItems.flatMap(spellingParts));
  }, [isRevealCategory, displayItems]);

  // Start (or replay) the film from the top. Deliberately independent of
  // the film's own state: the autoplay effect depends on this callback, and
  // a new identity mid-film would re-run it and speak over the narration.
  const playFilm = useCallback(() => {
    // The name must never talk over the narration
    cancelVoice();
    track('film_play', { category, item: currentItem.enName ?? currentItem.name });
    setFilmRun({ index: currentIndex, state: 'playing' });
  }, [cancelVoice, currentIndex, currentItem, category]);

  const filmAdvanceTimer = useRef(null);
  const stopAutoplay = useCallback(() => {
    clearTimeout(filmAdvanceTimer.current);
    setIsAutoplay(false);
  }, []);

  // Play carries on with the NEXT slide — the one on screen has already
  // been seen and heard. From the last slide it wraps to the first.
  const startAutoplay = useCallback(() => {
    resetFilm();
    setCurrentIndex(currentIndex >= displayItems.length - 1 ? 0 : currentIndex + 1);
    setArrival((a) => a + 1);
    setIsAutoplay(true);
    hasInteracted.current = true;
  }, [resetFilm, currentIndex, displayItems.length]);

  // One autoplay step forward — after the spoken name, or after the film
  const autoAdvance = useCallback(() => {
    if (currentIndex >= displayItems.length - 1) {
      setIsAutoplay(false);
      onAutoplayComplete?.();
    } else {
      setCurrentIndex((prev) => prev + 1);
      setArrival((a) => a + 1);
    }
  }, [currentIndex, displayItems.length, onAutoplayComplete]);

  const handleFilmEnded = useCallback(() => {
    setFilmRun({ index: currentIndex, state: 'idle' });
    track('film_end', { category, item: currentItem.enName ?? currentItem.name });
    if (isAutoplay) filmAdvanceTimer.current = setTimeout(autoAdvance, 1500);
  }, [currentIndex, currentItem, category, isAutoplay, autoAdvance]);

  // The browser refused sound-on playback: back to the poster so a tap can
  // start it, and autoplay moves on rather than stalling on a still
  const handleFilmBlocked = useCallback(() => {
    resetFilm();
    if (isAutoplay) autoAdvance();
  }, [resetFilm, isAutoplay, autoAdvance]);

  // Speak the first item when entering the page — held while the category
  // intro page is up (holdIntro), so the word lands as the reveal opens.
  // Queued, not spoken over, in case an announcement is still playing.
  // Ref-guarded because StrictMode double-runs mount effects in dev, and an
  // enqueued utterance isn't canceled by the second run — the first word
  // would play twice. Refs survive StrictMode's simulated remount.
  const spokeOnMount = useRef(false);
  useEffect(() => {
    if (holdIntro || spokeOnMount.current || isAutoplay) return;
    spokeOnMount.current = true;
    // Reveal categories open on the word alone, spelled out letter by letter
    if (isRevealCategory) speakSpelling({ enqueue: true });
    else speakCurrent({ enqueue: true });
    hasInteracted.current = true;
  }, [holdIntro]); // eslint-disable-line react-hooks/exhaustive-deps

  // Speak and change background when navigating manually (non-autoplay)
  useEffect(() => {
    if (isAutoplay) return;
    if (hasInteracted.current && prevIndexRef.current !== currentIndex) {
      // Reveal categories spell the next word; it is spoken on reveal
      if (isRevealCategory) speakSpelling();
      else speakCurrent();
      if (category === 'alphabets') {
        setBgColor((c) => nextBgColor(bgColors, c));
      }
    }
    prevIndexRef.current = currentIndex;
  }, [currentIndex, speakCurrent, speakSpelling, isAutoplay, category, isRevealCategory]);

  // Autoplay effect: speak current item, then advance after speech ends
  useEffect(() => {
    if (!isAutoplay) return;

    let advanceTimer;
    let fallbackTimer;
    let cancelled = false;

    // Autoplay is passive listening, so the voice keeps its picture pairing:
    // reveal stays on for the whole run instead of gating each word
    if (isRevealCategory) setRevealed(true);
    // ...and each word is spelled first, then said: "B, E, D — bed!"
    const ended = isRevealCategory
      ? speak([...spellParts, itemPart(currentItem)], spellPacing(spellParts))
      : speakItem(currentItem);
    if (category === 'alphabets') {
      setBgColor((c) => nextBgColor(bgColors, c));
    }

    // A film item plays its film after the name; the film's own ending
    // (handleFilmEnded) then advances, however long it runs
    let stepped = false;
    const advance = () => {
      if (cancelled || stepped) return;
      stepped = true;
      clearTimeout(fallbackTimer);
      clearTimeout(advanceTimer);
      if (film) playFilm();
      else autoAdvance();
    };

    const onSpeechEnd = () => {
      if (cancelled) return;
      advanceTimer = setTimeout(advance, film ? 600 : 1500);
    };

    ended.then(onSpeechEnd);

    // Fallback in case the ended/onend event doesn't fire
    // (a spelled word runs longer — allow a second per letter on top)
    const letterCount = isRevealCategory ? String(currentItem.name).length : 0;
    fallbackTimer = setTimeout(advance, 5000 + letterCount * 1000);

    return () => {
      cancelled = true;
      clearTimeout(advanceTimer);
      clearTimeout(fallbackTimer);
    };
  }, [isAutoplay, currentIndex, speak, speakItem, spellParts, currentItem, category, isRevealCategory, film, playFilm, autoAdvance]);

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
    if (isCoolingDownRef.current) return;
    stopAutoplay();
    hasInteracted.current = true;
    if (isRevealCategory && !revealed) {
      // Picture and word arrive together, after the spelling
      setRevealed(true);
      speakCurrent();
    } else if (film && !filmStarted) {
      // First press on a film item plays it; the next one moves on
      playFilm();
    } else {
      setRevealed(false);
      setCurrentIndex((prev) => (prev < displayItems.length - 1 ? prev + 1 : 0));
      setArrival((a) => a + 1);
    }
    startCooldown();
  }, [displayItems.length, startCooldown, stopAutoplay, isRevealCategory, revealed, speakCurrent, film, filmStarted, playFilm]);

  // Going back is a correction, so it mirrors goNext step-for-step and
  // skips the cooldown that only exists to stop forward mashing.
  const goPrev = useCallback(() => {
    stopAutoplay();
    hasInteracted.current = true;
    if (isRevealCategory && revealed) {
      // Back to the word alone — spelled again, like any arrival on it
      setRevealed(false);
      speakSpelling();
    } else if (filmStarted && filmState !== 'idle') {
      // Back out of a running film to its poster first
      resetFilm();
    } else {
      setRevealed(false);
      setCurrentIndex((prev) => (prev > 0 ? prev - 1 : displayItems.length - 1));
      setArrival((a) => a + 1);
    }
  }, [displayItems.length, stopAutoplay, isRevealCategory, revealed, speakSpelling, filmStarted, filmState, resetFilm]);

  // Asking to hear it again repeats whatever this step said: the spelling
  // while a reveal word still stands alone, the word once its picture is up
  const sayAgain = useCallback(() => {
    if (isRevealCategory && !revealed) speakSpelling();
    else speakCurrent();
  }, [isRevealCategory, revealed, speakSpelling, speakCurrent]);

  // The speaker button: say the name again (a running film gives way)
  const handleSpeak = () => {
    stopAutoplay();
    hasInteracted.current = true;
    if (filmState !== 'idle') resetFilm();
    sayAgain();
  };

  // Tapping the picture (or Space/Enter): a film item plays, pauses and
  // resumes; everything else says its name
  const handleItemClick = useCallback(() => {
    stopAutoplay();
    hasInteracted.current = true;
    if (!film) {
      sayAgain();
    } else if (filmState === 'idle') {
      playFilm();
    } else {
      setFilmRun({
        index: currentIndex,
        state: filmState === 'playing' ? 'paused' : 'playing',
      });
    }
  }, [stopAutoplay, film, filmState, sayAgain, currentIndex, playFilm]);

  // Up/Down (or a vertical swipe): the same item, another of its pictures
  // or clips — quietly, the name isn't said again. Items with a single
  // example ignore it.
  const examples = variantList(currentItem);
  const stepVariant = useCallback((dir) => {
    if (!examples || examples.length < 2) return false;
    // Same wait as Next, so a flurry of swipes can't strobe the pictures
    if (isCoolingDownRef.current) return true;
    stopAutoplay();
    hasInteracted.current = true;
    const from = shownItem.variantIndex ?? 0;
    setVariantFlip({ arrival, index: (from + dir + examples.length) % examples.length });
    startCooldown();
    return true;
  }, [examples, stopAutoplay, shownItem, arrival, startCooldown]);
  useVerticalSwipe(stepVariant, !holdIntro);

  // Keyboard navigation — inert while the intro page is up (its own
  // listener turns those keys into "skip the intro")
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (holdIntro || e.repeat || ownedByFocusedControl(e)) return;
      if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (stepVariant(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleItemClick();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, handleItemClick, stepVariant, holdIntro]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearTimeout(cooldownTimerRef.current);
      clearTimeout(filmAdvanceTimer.current);
    };
  }, []);

  const renderItem = () => {
    switch (category) {
      case 'alphabets':
        return (
          <span className="font-bold leading-none select-none text-white" style={{
            fontSize: 'min(25vw, 40vh)',
            textShadow: '4px 4px 10px rgba(0,0,0,0.3)',
            fontFamily: 'Arial, sans-serif'
          }}>
            {currentItem.display}
          </span>
        );

      case 'numbers': {
        // Every ten-frame the chosen range needs is reserved from item 1,
        // sized so the tallest stack (1–40) still fits under the numeral
        const capacity = displayItems.length;
        return (
          <div
            className={`flex items-center ${
              shortViewport ? 'flex-row gap-6' : 'flex-col gap-4 md:gap-6'
            }`}
          >
            <span className="text-6xl md:text-8xl font-bold text-gray-400">
              {currentItem.value}
            </span>
            <CountingFrames
              count={currentItem.value}
              capacity={capacity}
              icon={objectIcons?.[objectType] || '🥚'}
              hero
            />
          </div>
        );
      }

      case 'colors':
        return (
          <div className="flex flex-col items-center gap-6">
            <div
              className="w-[var(--img-hero)] h-[var(--img-hero)] rounded-full shadow-2xl border-4 border-white transition-transform motion-safe:hover:scale-105"
              style={{
                backgroundColor: currentItem.hex,
                boxShadow: currentItem.name === 'White' 
                  ? '0 25px 50px -12px rgba(0, 0, 0, 0.25), inset 0 0 0 2px #e5e7eb' 
                  : '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
              }}
            />
            <span className={`text-4xl md:text-6xl font-bold text-gray-600 ${caseClass}`}>
              {currentItem.name}
            </span>
          </div>
        );

      case 'shapes':
        return (
          <div className="flex flex-col items-center gap-6">
            <div className="w-[var(--img-hero)] h-[var(--img-hero)]">
              {/* 3D shapes are live: drag to turn, tap to hear the name */}
              {currentItem.solid ? (
                <SolidViewer
                  kind={currentItem.solid}
                  color={shapeColor}
                  label={currentItem.name}
                  real={currentItem.real}
                  turn={arrival}
                />
              ) : (
                currentItem.svg(shapeColor)
              )}
            </div>
            <span className={`text-4xl md:text-6xl font-bold text-gray-600 ${caseClass}`}>
              {currentItem.name}
            </span>
          </div>
        );

      default:
        if (category?.startsWith('phonics-')) {
          const hasMedia = Boolean(currentItem.image || currentItem.video);
          const word = currentItem.onset
            ? `${currentItem.onset}${currentItem.rime}`
            : String(currentItem.name);
          return (
            <div className="flex flex-row items-center justify-center gap-6 md:gap-12">
              <span
                className={`font-bold leading-none select-none tracking-wide text-center ${caseClass}`}
                style={{
                  // My Words entries can be long (Excavator) — shrink with
                  // length so word and picture share the row; 3-letter
                  // family words cap out at the classic size
                  fontSize: hasMedia
                    ? `min(${Math.min(16, 110 / word.length)}vw, 26vh)`
                    : 'min(22vw, 32vh)',
                  fontFamily: 'Arial, sans-serif',
                }}
              >
                {currentItem.onset ? (
                  <>
                    <span className="text-gray-700">{currentItem.onset}</span>
                    <span className="text-orange-500">{currentItem.rime}</span>
                  </>
                ) : (
                  // Custom words read as one plain word — no rime split
                  <span className="text-gray-700">{word}</span>
                )}
              </span>
              {/* Slot is always reserved so the word never moves on reveal */}
              {hasMedia && (
                <div className="w-[var(--img-hero)] h-[var(--img-hero)] flex-shrink-0">
                  {revealed && (
                    <ItemMedia
                      item={shownItem}
                      alt={currentItem.name}
                      className="w-full h-full object-contain rounded-2xl shadow-lg bg-white"
                    />
                  )}
                </div>
              )}
            </div>
          );
        }
        if (currentItem.image || currentItem.video) {
          return (
            <div className="flex flex-col items-center gap-6">
              {film ? (
                <FilmPlayer
                  key={`${film}|${filmAudio}`}
                  src={film}
                  audioSrc={filmAudio}
                  poster={currentItem.image}
                  alt={currentItem.name}
                  state={filmState}
                  watched={filmStarted}
                  onEnded={handleFilmEnded}
                  onBlocked={handleFilmBlocked}
                  className="w-[var(--img-hero)] h-[var(--img-hero)] rounded-2xl shadow-lg bg-white"
                />
              ) : (
                <ItemMedia
                  item={shownItem}
                  alt={currentItem.name}
                  className="w-[var(--img-hero)] h-[var(--img-hero)] object-contain rounded-2xl shadow-lg bg-white"
                />
              )}
              <span className={`text-4xl md:text-6xl font-bold text-gray-600 ${caseClass}`}>
                {currentItem.name}
              </span>
            </div>
          );
        }
        return null;
    }
  };

  const isAlphabets = category === 'alphabets';
  const Hero = currentItem?.solid ? 'div' : 'button';
  const shortViewport = useShortViewport();

  return (
    <div
      className="flex-1 flex flex-col items-center justify-center p-4 relative transition-colors duration-300"
      style={isAlphabets ? { backgroundColor: bgColor } : undefined}
    >
      {/* Main display - clickable to speak. A draggable 3D shape can't live
          inside a <button> (no interactive content in buttons), so solids
          get a plain div; Space/Enter and the speaker button still speak. */}
      <Hero
        onClick={handleItemClick}
        className={`flex items-center justify-center min-h-[50vh] cursor-pointer hover:opacity-90 transition-opacity ${
          isAlphabets ? 'focus-visible:outline-white/70' : ''
        }`}
        aria-label={`${film ? 'Play' : 'Speak'} ${currentItem?.name}`}
      >
        {renderItem()}
      </Hero>

      {/* Top-right controls */}
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          onClick={() => isAutoplay ? stopAutoplay() : startAutoplay()}
          className={`p-3 rounded-full transition-colors ${
            isAlphabets ? 'focus-visible:outline-white/70' : ''
          } ${
            isAutoplay
              ? 'bg-red-100 text-red-600 hover:bg-red-200'
              : isAlphabets
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-green-100 text-green-600 hover:bg-green-200'
          }`}
          aria-label={isAutoplay ? 'Stop autoplay' : 'Start autoplay'}
        >
          {isAutoplay ? <Square size={24} /> : <Play size={24} />}
        </button>
        <button
          onClick={handleSpeak}
          className={`p-3 rounded-full transition-colors ${
            isAlphabets
              ? 'bg-white/20 text-white hover:bg-white/30 focus-visible:outline-white/70'
              : 'bg-blue-100 text-blue-600 hover:bg-blue-200'
          }`}
          aria-label="Speak"
        >
          <Volume2 size={24} />
        </button>
      </div>

      {/* Navigation arrows: on narrow screens they flank the page counter at
          the bottom (floating at mid-height they overlap the hero card;
          alphabets is just a glyph on a colored background, so floating stays
          fine there). bottom-8 centers the 80px buttons on the bottom-16
          counter. */}
      <div
        className={
          isAlphabets
            ? 'absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-between px-2 md:px-8 pointer-events-none'
            : 'absolute inset-x-0 bottom-8 md:bottom-auto md:top-1/2 md:-translate-y-1/2 flex justify-between px-2 md:px-8 pointer-events-none'
        }
      >
        <button
          onClick={goPrev}
          className={`pointer-events-auto p-4 rounded-full transition-all opacity-70 md:opacity-40 hover:opacity-100 motion-safe:active:scale-95 active:opacity-100 ${
            isAlphabets ? 'hover:bg-white/20 focus-visible:outline-white/70' : 'hover:bg-gray-200'
          }`}
          aria-label="Previous"
        >
          <ChevronLeft size={48} className={isAlphabets ? 'text-white' : 'text-gray-500'} />
        </button>
        <button
          onClick={goNext}
          disabled={isCoolingDown}
          className={`pointer-events-auto p-4 rounded-full transition-all ${
            isAlphabets ? 'focus-visible:outline-white/70' : ''
          } ${
            isCoolingDown
              ? 'opacity-15 cursor-not-allowed'
              : `opacity-70 md:opacity-40 hover:opacity-100 motion-safe:active:scale-95 active:opacity-100 ${isAlphabets ? 'hover:bg-white/20' : 'hover:bg-gray-200'}`
          }`}
          aria-label="Next"
        >
          <ChevronRight size={48} className={isAlphabets ? 'text-white' : 'text-gray-500'} />
        </button>
      </div>

      {/* Progress indicators — display-only on touch, clickable via a padded
          hit box for mouse/keyboard; a plain counter replaces them on
          phones/short landscape (see .progress-dots in index.css) */}
      <div
        className={`progress-count absolute bottom-16 text-sm font-medium ${
          isAlphabets ? 'text-white/60' : 'text-gray-400'
        }`}
      >
        {currentIndex + 1} / {displayItems.length}
      </div>
      <div className="progress-dots absolute bottom-16 flex flex-wrap justify-center max-w-[90%] touch-display-only">
        {displayItems.map((_, idx) => (
          <button
            key={idx}
            onClick={() => {
              stopAutoplay();
              hasInteracted.current = true;
              setRevealed(false);
              resetFilm();
              setCurrentIndex(idx);
            }}
            className={`group w-6 h-6 flex items-center justify-center ${
              isAlphabets ? 'focus-visible:outline-white/70' : ''
            }`}
            aria-label={`Go to item ${idx + 1}`}
          >
            <span
              className={`rounded-full transition-all duration-300 ${
                idx === currentIndex
                  ? (isAlphabets ? 'bg-white' : 'bg-gray-500') + ' w-3 h-3'
                  : (isAlphabets ? 'bg-white/40 group-hover:bg-white/60' : 'bg-gray-300 group-hover:bg-gray-400') + ' w-2 h-2'
              }`}
            />
          </button>
        ))}
      </div>

      <div className={`absolute bottom-6 text-xs md:text-sm ${isAlphabets ? 'text-white/40' : 'text-gray-400'}`}>
        {isAutoplay
          ? `${t('scroll.autoplay')}: ${currentIndex + 1} / ${displayItems.length}`
          : isRevealCategory && !revealed
            ? t('scroll.revealHint')
            : film
              ? t('scroll.filmHint')
              : t('scroll.hint')}
      </div>
    </div>
  );
};

export default ScrollView;
