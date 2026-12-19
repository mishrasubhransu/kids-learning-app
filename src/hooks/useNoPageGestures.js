import { useEffect } from 'react';

// While a tracing board is on screen, the page must never zoom or pan.
// lib/blockPageZoom already stops a two-finger pinch app-wide, but a toddler
// tracing with a flat finger can land a second contact a moment later (or
// beside the board, where the page still allows panning), and the zoomed
// page then slides around under the stroke. Here every browser gesture is
// off: touch-action none on the whole document, every touch drag cancelled,
// a second finger cancelled the moment it lands, iOS gesture events, double
// taps, ctrl+wheel and the keyboard zoom keys (a wrist on the laptop).
// Taps still work — buttons are clicks, the board is pointer events.
const LOCK_CLASS = 'no-page-gestures';

export default function useNoPageGestures() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(LOCK_CLASS);

    const cancel = (e) => {
      if (e.cancelable) e.preventDefault();
    };
    const multiTouch = (e) => {
      if (e.touches.length > 1) cancel(e);
    };
    const ctrlWheel = (e) => {
      if (e.ctrlKey || e.metaKey) cancel(e);
    };
    const zoomKeys = (e) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) cancel(e);
    };

    const opts = { passive: false, capture: true };
    const listeners = [
      ['touchstart', multiTouch],
      ['touchmove', cancel],
      ['gesturestart', cancel],
      ['gesturechange', cancel],
      ['gestureend', cancel],
      ['dblclick', cancel],
      ['wheel', ctrlWheel],
      ['keydown', zoomKeys],
    ];
    listeners.forEach(([type, fn]) => document.addEventListener(type, fn, opts));
    return () => {
      root.classList.remove(LOCK_CLASS);
      listeners.forEach(([type, fn]) => document.removeEventListener(type, fn, opts));
    };
  }, []);
}
