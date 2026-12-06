import { useState, useEffect, useCallback, useRef } from 'react';
import { ChevronLeft, ChevronRight, Volume2, Play, Square } from 'lucide-react';
import HomeButton from './ui/HomeButton';
import useChildSetting from '../hooks/useChildSetting';
import {
  letterSounds,
  letterImageSrc,
  letterAudioSrc,
  letterPhrase,
} from '../data/letterSounds';
import preloadImages from '../utils/preloadImages';
import ownedByFocusedControl from '../utils/ownedByFocusedControl';
import nextBgColor from '../utils/nextBgColor';
import useVerticalSwipe from '../hooks/useVerticalSwipe';

// No yellow here: these back white text, and white on #f1c40f is ~1.6:1
// (it would also swallow the yellow letter-highlight in HighlightedWord)
const bgColors = [
  '#e74c3c', '#8e44ad', '#3498db', '#1abc9c',
  '#e67e22', '#2ecc71', '#ff0066', '#34495e',
];

const randomWordIdx = (letter) =>
  Math.floor(Math.random() * letterSounds[letter].words.length);

// Highlight the letter inside the word (first match, or the trailing x in "Fox")
const HighlightedWord = ({ letter, name }) => {
  const idx = name.toLowerCase().indexOf(letter);
  if (idx === -1) return <span>{name}</span>;
  return (
    <span>
      {name.slice(0, idx)}
      <span className="text-yellow-300">{name[idx]}</span>
      {name.slice(idx + 1)}
    </span>
  );
};

const LetterSoundsView = () => {
  const [current, setCurrent] = useState({ index: 0, wordIdx: randomWordIdx(0) });
  const [bgColor, setBgColor] = useState(bgColors[0]);
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  // Mirrors isAudioPlayingRef so the Next arrow can show the locked state
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [isAutoplay, setIsAutoplay] = useState(false);
  // 'capital' shows only uppercase everywhere; 'small' adds lowercase
  const [letterCase] = useChildSetting('letterCase', 'capital', {
    legacyKey: 'setting-letterCase',
  });
  const audioRef = useRef(null);
  const isCoolingDownRef = useRef(false);
  const cooldownTimerRef = useRef(null);
  // Forward navigation waits for the clip to finish, however long it is
  const isAudioPlayingRef = useRef(false);
  const unlockTimerRef = useRef(null);
  // Autoplay's hook into "the current clip finished" (set while autoplaying)
  const onClipEndRef = useRef(null);

  const { letter, words } = letterSounds[current.index];
  const word = words[current.wordIdx];

  // ElevenLabs clips only — no browser TTS here, an interrupted play()
  // promise would otherwise stack robot speech on top of the next clip.
  const playCurrent = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(letterAudioSrc(letter, word.slug));
    audioRef.current = audio;
    isAudioPlayingRef.current = true;
    let done = false;
    const clear = () => {
      // A superseded clip's late ended/error/abort must not unlock the
      // clip that replaced it (StrictMode remount, rapid navigation); the
      // done guard keeps the 5s stall fallback from re-firing autoplay
      if (done || audioRef.current !== audio) return;
      done = true;
      isAudioPlayingRef.current = false;
      setIsAudioPlaying(false);
      onClipEndRef.current?.();
    };
    audio.addEventListener('ended', clear);
    audio.addEventListener('error', clear);
    // If the network stalls and neither event ever fires, unlock anyway —
    // otherwise forward navigation dead-locks for the rest of the session
    clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = setTimeout(clear, 5000);
    audio
      .play()
      .then(() => {
        if (audioRef.current === audio) setIsAudioPlaying(true);
      })
      .catch(clear);
  }, [letter, word]);

  // Play on mount and whenever the letter/word changes
  useEffect(() => {
    playCurrent();
  }, [playCurrent]);

  // The next letter's word is picked at random on arrival, so warm every
  // candidate image for it
  useEffect(() => {
    const next = letterSounds[(current.index + 1) % letterSounds.length];
    preloadImages(next.words.map((w) => letterImageSrc(w.slug)));
  }, [current.index]);

  // Stop audio when leaving the page
  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      clearTimeout(cooldownTimerRef.current);
      clearTimeout(unlockTimerRef.current);
    };
  }, []);

  const startCooldown = useCallback(() => {
    isCoolingDownRef.current = true;
    setIsCoolingDown(true);
    clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = setTimeout(() => {
      isCoolingDownRef.current = false;
      setIsCoolingDown(false);
    }, 1000);
  }, []);

  const goTo = useCallback((indexFn) => {
    setCurrent((prev) => {
      const index = indexFn(prev.index);
      return { index, wordIdx: randomWordIdx(index) };
    });
    setBgColor((c) => nextBgColor(bgColors, c));
  }, []);

  const goNext = useCallback(() => {
    if (isCoolingDownRef.current || isAudioPlayingRef.current) return;
    setIsAutoplay(false);
    goTo((i) => (i < letterSounds.length - 1 ? i + 1 : 0));
    startCooldown();
  }, [goTo, startCooldown]);

  // Back skips the cooldown — it only exists to stop forward mashing
  const goPrev = useCallback(() => {
    setIsAutoplay(false);
    goTo((i) => (i > 0 ? i - 1 : letterSounds.length - 1));
  }, [goTo]);

  // Autoplay (same ▶ as the other lessons): advance a beat after each clip
  // ends, stop after Z. Arrows and dots stop it; a picture tap just replays.
  useEffect(() => {
    if (!isAutoplay) return;
    let advanceTimer;
    onClipEndRef.current = () => {
      advanceTimer = setTimeout(() => {
        if (current.index >= letterSounds.length - 1) setIsAutoplay(false);
        else goTo((i) => i + 1);
      }, 1200);
    };
    return () => {
      clearTimeout(advanceTimer);
      onClipEndRef.current = null;
    };
  }, [isAutoplay, current.index, goTo]);

  const startAutoplay = useCallback(() => {
    setIsAutoplay(true);
    // Carry on with the NEXT letter — the one on screen has already been
    // heard (Z wraps to A). The letter-change effect plays its clip.
    goTo((i) => (i < letterSounds.length - 1 ? i + 1 : 0));
  }, [goTo]);

  // Up/Down (or a vertical swipe): the same letter with another of its
  // words (a: airplane, apple…). The letter-change effect plays the new
  // word's clip — a different word, so it's news, not a repeat.
  const stepWord = useCallback((dir) => {
    if (words.length < 2) return false;
    // Same gate as Next: wait out the cooldown and the current clip
    if (isCoolingDownRef.current || isAudioPlayingRef.current) return true;
    setIsAutoplay(false);
    setCurrent((prev) => ({
      ...prev,
      wordIdx: (prev.wordIdx + dir + words.length) % words.length,
    }));
    startCooldown();
    return true;
  }, [words.length, startCooldown]);
  useVerticalSwipe(stepWord);

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.repeat || ownedByFocusedControl(e)) return;
      if (e.key === 'ArrowRight') {
        goNext();
      } else if (e.key === 'ArrowLeft') {
        goPrev();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (stepWord(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        playCurrent();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [goNext, goPrev, stepWord, playCurrent]);

  return (
    <div
      className="h-full flex flex-col items-center justify-center p-4 relative transition-colors duration-300 overflow-hidden"
      style={{ backgroundColor: bgColor }}
    >
      {/* Home button */}
      <div className="absolute top-4 left-4 z-10">
        <HomeButton />
      </div>

      {/* Autoplay + replay buttons */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
        <button
          onClick={() => (isAutoplay ? setIsAutoplay(false) : startAutoplay())}
          className={`p-3 rounded-full transition-colors focus-visible:outline-white/70 ${
            isAutoplay
              ? 'bg-red-100 text-red-600 hover:bg-red-200'
              : 'bg-white/20 text-white hover:bg-white/30'
          }`}
          aria-label={isAutoplay ? 'Stop autoplay' : 'Start autoplay'}
        >
          {isAutoplay ? <Square size={28} /> : <Play size={28} />}
        </button>
        <button
          onClick={playCurrent}
          className={`p-3 rounded-full text-white transition-colors focus-visible:outline-white/70 ${
            isAudioPlaying
              ? 'bg-white/30 motion-safe:animate-pulse'
              : 'bg-white/20 hover:bg-white/30'
          }`}
          aria-label="Say it again"
        >
          <Volume2 size={28} />
        </button>
      </div>

      {/* Main display - clickable to replay */}
      <button
        onClick={playCurrent}
        className="flex flex-col items-center gap-3 md:gap-5 cursor-pointer focus-visible:outline-white/70"
        aria-label={letterPhrase(letter, word)}
      >
        <span
          className="font-bold leading-none select-none text-white"
          style={{
            fontSize: 'min(18vw, 22vh)',
            textShadow: '4px 4px 10px rgba(0,0,0,0.3)',
            fontFamily: 'Arial, sans-serif',
          }}
        >
          {/* Small mode is lowercase only — no capital beside it */}
          {letterCase === 'small' ? letter : letter.toUpperCase()}
        </span>

        <img
          key={word.slug}
          src={letterImageSrc(word.slug)}
          alt={word.name}
          className="w-[var(--img-hero)] h-[var(--img-hero)] object-contain rounded-3xl shadow-2xl bg-white"
        />

        <span
          className="text-4xl md:text-6xl font-bold text-white select-none"
          style={{ textShadow: '2px 2px 8px rgba(0,0,0,0.3)' }}
        >
          <HighlightedWord
            letter={letter}
            name={letterCase === 'capital' ? word.name.toUpperCase() : word.name.toLowerCase()}
          />
        </span>
      </button>

      {/* Navigation arrows: on narrow screens they flank the page counter at
          the bottom (floating at mid-height they overlap the word image).
          bottom-2 centers the 80px buttons on the bottom-10 counter. */}
      <div className="absolute inset-x-0 bottom-2 md:bottom-auto md:top-1/2 md:-translate-y-1/2 flex justify-between px-2 md:px-8 pointer-events-none">
        <button
          onClick={goPrev}
          className="pointer-events-auto p-4 rounded-full transition-all focus-visible:outline-white/70 opacity-70 md:opacity-40 hover:opacity-100 hover:bg-white/20 motion-safe:active:scale-95 active:opacity-100"
          aria-label="Previous letter"
        >
          <ChevronLeft size={48} className="text-white" />
        </button>
        <button
          onClick={goNext}
          disabled={isCoolingDown || isAudioPlaying}
          className={`pointer-events-auto p-4 rounded-full transition-all focus-visible:outline-white/70 ${
            isCoolingDown || isAudioPlaying
              ? 'opacity-15 cursor-not-allowed'
              : 'opacity-70 md:opacity-40 hover:opacity-100 hover:bg-white/20 motion-safe:active:scale-95 active:opacity-100'
          }`}
          aria-label="Next letter"
        >
          <ChevronRight size={48} className="text-white" />
        </button>
      </div>

      {/* Progress indicators — display-only on touch, clickable via a padded
          hit box for mouse/keyboard; a plain counter replaces them on
          phones/short landscape (see .progress-dots in index.css) */}
      <div className="progress-count absolute bottom-10 text-sm font-medium text-white/60">
        {current.index + 1} / {letterSounds.length}
      </div>
      <div className="progress-dots absolute bottom-10 flex flex-wrap justify-center max-w-[90%] touch-display-only">
        {letterSounds.map((entry, idx) => (
          <button
            key={entry.letter}
            onClick={() => {
              setIsAutoplay(false);
              setCurrent({ index: idx, wordIdx: randomWordIdx(idx) });
              setBgColor((c) => nextBgColor(bgColors, c));
            }}
            className="group w-6 h-6 flex items-center justify-center focus-visible:outline-white/70"
            aria-label={`Go to letter ${entry.letter.toUpperCase()}`}
          >
            <span
              className={`rounded-full transition-all duration-300 ${
                idx === current.index
                  ? 'bg-white w-3 h-3'
                  : 'bg-white/40 group-hover:bg-white/60 w-2 h-2'
              }`}
            />
          </button>
        ))}
      </div>

      <div className="absolute bottom-4 text-xs md:text-sm text-white/40">
        Arrow keys to move | Click the picture to hear it again
      </div>
    </div>
  );
};

export default LetterSoundsView;
