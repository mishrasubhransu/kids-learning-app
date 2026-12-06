import { useEffect, useRef } from 'react';

// Touch twin of the Up/Down arrow keys: a quick one-finger flick up calls
// onStep(1) (like ArrowDown: the next picture), a flick down onStep(-1).
// Mostly-vertical moves only, so a sideways drag or a tap never counts.
const MIN_DISTANCE = 50; // px
const MAX_DURATION = 800; // ms
const DOMINANCE = 1.5; // |dy| must beat |dx| by this much

export default function useVerticalSwipe(onStep, enabled = true) {
  const onStepRef = useRef(onStep);
  useEffect(() => {
    onStepRef.current = onStep;
  }, [onStep]);

  useEffect(() => {
    if (!enabled) return;
    let start = null;
    const onStart = (e) => {
      if (e.touches.length !== 1) {
        start = null;
        return;
      }
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, at: Date.now() };
    };
    const onEnd = (e) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const quick = Date.now() - start.at <= MAX_DURATION;
      start = null;
      if (!quick || Math.abs(dy) < MIN_DISTANCE) return;
      if (Math.abs(dy) < Math.abs(dx) * DOMINANCE) return;
      onStepRef.current(dy < 0 ? 1 : -1);
    };
    const onCancel = () => {
      start = null;
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [enabled]);
}
