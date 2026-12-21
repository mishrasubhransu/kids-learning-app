import { useEffect } from 'react';
import { isPageZoomed } from '../lib/blockPageZoom';

// While a drag surface is on screen (tracing board, addition crates), the
// page must hold completely still. Zoom is already off app-wide
// (lib/blockPageZoom); this adds the PAN lock on top: touch-action none on
// the whole document and every one-finger touch drag cancelled, so the page
// never scrolls or slides under a stroke. It repeats the zoom blocks too
// (second finger, iOS gesture events, double taps, ctrl+wheel, keyboard zoom
// keys) — harmless doubled. Taps still work — buttons are clicks, the board
// is pointer events.
const LOCK_CLASS = 'no-page-gestures';

export default function useNoPageGestures() {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(LOCK_CLASS);

    // stands aside while the page is zoomed, so a pinch can undo it (see
    // the escape hatch in lib/blockPageZoom)
    const cancel = (e) => {
      if (e.cancelable && !isPageZoomed()) e.preventDefault();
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
