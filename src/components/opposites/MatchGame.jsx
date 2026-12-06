import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Volume2, Play } from 'lucide-react';
import useVoice from '../../hooks/useVoice';
import useWordCase from '../../hooks/useWordCase';
import { thatWasPart, oppositeOfPart } from '../../lib/voiceKeys';
import useAudioFeedback from '../../hooks/useAudioFeedback';
import useAudioLock from '../../hooks/useAudioLock';
import preloadImages from '../../utils/preloadImages';
import ownedByFocusedControl from '../../utils/ownedByFocusedControl';
import { track } from '../../lib/analytics';
import SessionRecap from '../ui/SessionRecap';
import { localizedName } from '../../lib/locale';
import { useLocale } from '../../context/LocaleContext';
import { wordImages, pickRandom, pickPairExamples, wordSubject } from '../../data/opposites';

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Each round: one prompt word, its opposite among distractors from other
// pairs — drawn from allItems (the full pair list) so a session-capped
// `items` pool doesn't shrink distractor variety.
function buildRounds(items, difficulty, allItems) {
  let roundCount;
  let choiceCount;
  switch (difficulty) {
    case 'easy':
      roundCount = 5;
      choiceCount = 2;
      break;
    case 'medium':
      roundCount = 10;
      choiceCount = 3;
      break;
    default:
      roundCount = items.length;
      choiceCount = 4;
  }

  return shuffle(items).slice(0, roundCount).map((pair) => {
    const promptSide = Math.floor(Math.random() * 2);
    const promptWord = pair.pair[promptSide];
    const answerWord = pair.pair[1 - promptSide];
    // Prompt and answer come from the SAME example slot, so they stay a
    // matched set — up arrow with down arrow, cat up with cat down — never
    // a cat answering an arrow
    const examples = pickPairExamples(pair, wordImages);

    // Pairs sharing a word are out (Old is in Young/Old AND Old/New — New
    // would be a second right answer to "the opposite of old")
    const distractors = shuffle(
      allItems.filter((p) => p.id !== pair.id && !p.pair.some((w) => pair.pair.includes(w)))
    )
      .slice(0, choiceCount - 1)
      .map((p) => {
        const side = Math.floor(Math.random() * 2);
        return {
          word: p.pair[side],
          subject: wordSubject(p, p.pair[side]),
          image: pickRandom(wordImages(p, p.pair[side])),
        };
      });

    return {
      promptWord,
      promptSubject: wordSubject(pair, promptWord),
      promptImage: examples[promptWord],
      answerWord,
      choices: shuffle([
        {
          word: answerWord,
          subject: wordSubject(pair, answerWord),
          image: examples[answerWord],
        },
        ...distractors,
      ]),
    };
  });
}

const MatchGame = ({ items, difficulty, allItems = items }) => {
  const [rounds, setRounds] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selected, setSelected] = useState(null);
  const [isCorrect, setIsCorrect] = useState(null);
  const [hasStarted, setHasStarted] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [gameComplete, setGameComplete] = useState(false);
  // Completion payoff is the recap sticker moment; its spoken line replaces
  // the old "Great job! You found N opposites!" callout.
  const [showRecap, setShowRecap] = useState(false);
  const { t } = useLocale();
  const { speak, cancel } = useVoice();
  const caseClass = useWordCase();
  const { playPositive, playEncouragement } = useAudioFeedback();
  const { locked, withLock } = useAudioLock();
  const advanceTimerRef = useRef(null);
  const wrongResetTimerRef = useRef(null);

  const current = rounds[currentIdx];

  const resetGame = useCallback(() => {
    setRounds(buildRounds(items, difficulty, allItems));
    setCurrentIdx(0);
    setSelected(null);
    setIsCorrect(null);
    setCorrectCount(0);
    setGameComplete(false);
  }, [items, difficulty, allItems]);

  useEffect(() => {
    resetGame();
    setHasStarted(false);
  }, [resetGame]);

  useEffect(() => {
    return () => {
      clearTimeout(advanceTimerRef.current);
      clearTimeout(wrongResetTimerRef.current);
    };
  }, []);

  // Warm the current round (covers the start screen) and the next one
  useEffect(() => {
    const targets = [rounds[currentIdx], rounds[currentIdx + 1]].filter(Boolean);
    preloadImages(
      targets.flatMap((r) => [r.promptImage, ...r.choices.map((c) => c.image)])
    );
  }, [rounds, currentIdx]);

  const askRound = useCallback((round) => {
    if (round && !locked()) speak(oppositeOfPart(round.promptSubject));
  }, [speak, locked]);

  const handleStart = () => {
    setHasStarted(true);
    setTimeout(() => askRound(rounds[0]), 100);
  };

  const handleRestart = () => {
    const fresh = buildRounds(items, difficulty, allItems);
    setRounds(fresh);
    setCurrentIdx(0);
    setSelected(null);
    setIsCorrect(null);
    setCorrectCount(0);
    setGameComplete(false);
    setHasStarted(true);
    setTimeout(() => askRound(fresh[0]), 400);
  };

  const nextRound = useCallback(() => {
    clearTimeout(advanceTimerRef.current);
    clearTimeout(wrongResetTimerRef.current);
    if (currentIdx >= rounds.length - 1) {
      setGameComplete(true);
      setShowRecap(true); // recap sticker moment over the trophy screen
      return;
    }
    const nextIdx = currentIdx + 1;
    setCurrentIdx(nextIdx);
    setSelected(null);
    setIsCorrect(null);
    setTimeout(() => askRound(rounds[nextIdx]), 400);
  }, [currentIdx, rounds, askRound]);

  const handleSelect = (word) => {
    // Ignore taps while feedback audio is playing — a fast second tap would
    // start another clip on top of the one still speaking.
    if (locked()) return;
    if (selected !== null && isCorrect) return;
    // A retry during wrong-answer feedback must kill the pending reset,
    // or the stale timer wipes the new selection mid-celebration.
    clearTimeout(wrongResetTimerRef.current);
    cancel(); // an in-flight question shouldn't keep talking under the feedback
    setSelected(word);

    if (word === current.answerWord) {
      setIsCorrect(true);
      const newCount = correctCount + 1;
      setCorrectCount(newCount);
      track('answer', {
        category: 'opposites',
        mode: 'match',
        item: current.answerWord,
        meta: { correct: true, difficulty },
      });
      withLock(() => playPositive(newCount)).then(() => {
        advanceTimerRef.current = setTimeout(() => nextRound(), 800);
      });
    } else {
      setIsCorrect(false);
      track('answer', {
        category: 'opposites',
        mode: 'match',
        item: current.answerWord,
        meta: { correct: false, picked: word, difficulty },
      });
      // Name what they picked, then re-ask — built from the two per-word
      // clip groups instead of a clip per (picked, prompt) pairing
      withLock(() =>
        playEncouragement().then(() =>
          speak([
            thatWasPart(current.choices.find((c) => c.word === word)?.subject ?? word),
            oppositeOfPart(current.promptSubject),
          ])
        )
      ).then(() => {
        // Reset only after the spoken correction ends, so the moment taps
        // work again is also the moment the board looks ready for a retry.
        wrongResetTimerRef.current = setTimeout(() => {
          setSelected(null);
          setIsCorrect(null);
        }, 600);
      });
    }
  };

  // Each tile shows a round's pair — prompt and answer in one frame, same
  // two-up format as the opposites intro collage
  const recapTiles = useMemo(() => {
    if (!gameComplete) return [];
    return rounds.slice(0, 6).map((r) => ({
      images: [
        r.promptImage,
        r.choices.find((c) => c.word === r.answerWord)?.image,
      ].filter(Boolean),
    }));
  }, [gameComplete, rounds]);

  // Keyboard: space/enter to start, R to repeat
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.repeat || ownedByFocusedControl(e)) return;
      if (!hasStarted && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleStart();
      } else if (e.key === 'r' || e.key === 'R') {
        askRound(current);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasStarted, current, askRound]);

  if (gameComplete) {
    return (
      <>
      {showRecap && (
        <SessionRecap
          category="opposites"
          mode="match"
          tiles={recapTiles}
          onDone={() => setShowRecap(false)}
        />
      )}
      <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8">
        <div className="text-center">
          <div className="text-6xl md:text-8xl mb-4 motion-safe:animate-bounce" aria-hidden="true">🏆</div>
          <div className="text-3xl md:text-4xl mb-4 opposites-pop" aria-hidden="true">🎉 🎈 ⭐ 🎈 🎉</div>
          <h2 className="text-3xl md:text-5xl font-bold text-gray-700 mb-4">
            {t('opposites.allMatched')}
          </h2>
          <p className="text-lg md:text-xl text-gray-500 mb-8">
            {t('opposites.matchedMsg', { count: rounds.length })}
          </p>
          <button
            onClick={handleRestart}
            className="inline-flex items-center gap-3 px-8 py-4 bg-blue-500 text-white rounded-xl font-semibold text-xl hover:bg-blue-600 transition-colors shadow-lg"
          >
            <Play size={28} />
            {t('opposites.playAgain')}
          </button>
        </div>
      </div>
      </>
    );
  }

  if (!hasStarted) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8">
        <div className="text-center">
          <h2 className="text-3xl md:text-5xl font-bold text-gray-700 mb-6">
            {t('opposites.matchTitle')}
          </h2>
          <p className="text-lg text-gray-500 mb-8">
            {t('opposites.matchHint')}
          </p>
          <button
            onClick={handleStart}
            className="inline-flex items-center gap-3 px-8 py-4 bg-blue-500 text-white rounded-xl font-semibold text-xl hover:bg-blue-600 transition-colors shadow-lg"
          >
            <Play size={28} />
            {t('opposites.start')}
          </button>
          <p className="text-gray-400 text-sm mt-4">{t('test.orPress')}</p>
        </div>
      </div>
    );
  }

  if (!current) return null;

  const getChoiceStyle = (word) => {
    if (selected === null) {
      return 'bg-white border-4 border-transparent hover:border-blue-200 motion-safe:hover:scale-105';
    }
    if (selected === word) {
      return isCorrect
        ? 'bg-green-50 border-4 border-green-500 opposites-pop'
        : 'bg-red-50 border-4 border-red-400 opposites-shake';
    }
    return 'bg-white border-4 border-transparent opacity-60';
  };

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-6 relative">
      {/* Progress */}
      <div className="absolute top-3 right-4 text-sm md:text-base text-gray-400 font-medium">
        {currentIdx + 1} / {rounds.length}
      </div>

      {/* Prompt card */}
      <div className="flex flex-col items-center mb-6">
        <div className="rounded-3xl bg-white shadow-xl border-8 border-orange-300 p-3 md:p-4 flex flex-col items-center gap-1">
          <img
            src={current.promptImage}
            alt={localizedName(current.promptSubject)}
            className="w-[var(--img-prompt)] h-[var(--img-prompt)] object-contain rounded-xl"
            draggable={false}
          />
          <span className={`text-2xl md:text-3xl font-black ${caseClass} text-orange-500`}>
            {localizedName(current.promptSubject)}
          </span>
        </div>
        <button
          onClick={() => askRound(current)}
          className="mt-3 inline-flex items-center gap-2 px-4 py-2 bg-blue-100 text-blue-700 rounded-lg hover:bg-blue-200 transition-colors text-sm md:text-base"
        >
          <Volume2 size={18} />
          {t('opposites.oppositeOf', { name: localizedName(current.promptSubject) })}
        </button>
      </div>

      {/* Choices */}
      <div className="flex flex-wrap justify-center gap-4 md:gap-6">
        {current.choices.map((choice) => (
          <button
            key={choice.word}
            onClick={() => handleSelect(choice.word)}
            disabled={selected !== null && isCorrect}
            className={`${getChoiceStyle(choice.word)} rounded-2xl shadow-lg p-3 md:p-4 flex flex-col items-center gap-1 transition-all duration-200 cursor-pointer`}
          >
            <img
              src={choice.image}
              alt={localizedName(choice.subject)}
              className="w-[var(--img-choice)] h-[var(--img-choice)] object-contain rounded-xl pointer-events-none"
              draggable={false}
            />
            <span className="text-xl md:text-2xl font-bold text-gray-700">
              {localizedName(choice.subject)}
            </span>
          </button>
        ))}
      </div>

      {/* Feedback */}
      <div className="h-12 md:h-16 flex items-center justify-center mt-4">
        {isCorrect === true && <div className="text-4xl md:text-5xl">🎉</div>}
        {isCorrect === false && (
          <span className="text-xl text-orange-600 font-medium">{t('opposites.tryAgain')}</span>
        )}
      </div>

      <div className="absolute bottom-3 text-gray-400 text-xs md:text-sm">
        {t('opposites.repeatHint')}
      </div>
    </div>
  );
};

export default MatchGame;
