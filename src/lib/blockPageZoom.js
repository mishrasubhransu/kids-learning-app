import { track } from './analytics';

// Page zoom is off everywhere — every lesson, every test, the Parent Zone:
// a toddler's stray second finger must never leave the app zoomed in and
// sliding around. There is no screen where page zoom is wanted.
//
// - CSS (touch-action: pan-x pan-y on EVERY element in index.css) covers
//   Chrome/Android pinch and double-tap zoom. It has to be on every element,
//   not just html: touch-action only reaches up to the nearest scroll
//   container, and nearly every screen scrolls inside its own panel.
// - iOS Safari ignores that and the viewport's user-scalable=no for pinch,
//   so its gesture events are cancelled here, and so is any touch the
//   moment a second finger lands (touchstart, not just touchmove — a flat
//   finger can add the second contact a beat after the first) or moves.
// - Desktop: trackpad pinch arrives as ctrl+wheel, and ctrl/cmd + + - 0
//   are the keyboard zoom keys.
//
// Listeners are on the capture phase so no component can swallow the event
// first. One-finger scrolling still works; screens that need the page to
// hold completely still under a drag (tracing, addition) add
// hooks/useNoPageGestures on top. The family PhotoCropper keeps its own
// pinch: it works from pointer events and its own wheel listener, which
// cancelling the page default doesn't touch.
//
// Escape hatch: if the page ever IS zoomed (restored by the browser from
// before the block shipped, or a path we haven't closed), html gets
// .page-zoomed and every block lifts — CSS and JS, here and in
// useNoPageGestures — so a pinch can bring it back to 1. The block returns
// the moment the scale is back to 1. A zoom can never get stuck.
//
// Diagnostics: each time the page goes from unzoomed to zoomed, a
// `page_zoomed` event records the scale, the screen and the last touch /
// wheel / key event the block saw (and whether it could cancel it) — the
// evidence for closing whatever path is still open on a given device.

export const ZOOMED_CLASS = 'page-zoomed';
export const isPageZoomed = () => document.documentElement.classList.contains(ZOOMED_CLASS);

export default function blockPageZoom() {
  let last = null; // the last zoom-ish input the block saw
  const note = (e, via) => {
    const target = e.target instanceof Element ? e.target : null;
    last = {
      via,
      touches: e.touches?.length,
      cancelable: e.cancelable,
      at: Math.round(performance.now()),
      tag: target?.tagName,
      touchAction: target ? getComputedStyle(target).touchAction : undefined,
    };
  };

  const cancel = (e, via) => {
    note(e, via);
    if (isPageZoomed()) return;
    if (e.cancelable) e.preventDefault();
  };
  const multiTouch = (e) => {
    if (e.touches.length > 1) cancel(e, e.type);
  };
  const ctrlWheel = (e) => {
    if (e.ctrlKey || e.metaKey) cancel(e, 'ctrl-wheel');
  };
  const zoomKeys = (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) cancel(e, 'zoom-key');
  };
  const gesture = (e) => cancel(e, e.type);

  const opts = { passive: false, capture: true };
  document.addEventListener('gesturestart', gesture, opts);
  document.addEventListener('gesturechange', gesture, opts);
  document.addEventListener('gestureend', gesture, opts);
  document.addEventListener('touchstart', multiTouch, opts);
  document.addEventListener('touchmove', multiTouch, opts);
  document.addEventListener('wheel', ctrlWheel, opts);
  document.addEventListener('keydown', zoomKeys, opts);

  const vv = window.visualViewport;
  if (!vv) return;
  const sync = () => {
    const zoomed = vv.scale > 1.01;
    if (zoomed === isPageZoomed()) return;
    document.documentElement.classList.toggle(ZOOMED_CLASS, zoomed);
    if (zoomed) {
      track('page_zoomed', {
        meta: {
          scale: Math.round(vv.scale * 100) / 100,
          path: location.pathname,
          ua: navigator.userAgent,
          touchPoints: navigator.maxTouchPoints,
          last,
          msSinceLast: last ? Math.round(performance.now()) - last.at : null,
        },
      });
    }
  };
  vv.addEventListener('resize', sync);
  sync();
}
