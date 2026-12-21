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
export default function blockPageZoom() {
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
  document.addEventListener('gesturestart', cancel, opts);
  document.addEventListener('gesturechange', cancel, opts);
  document.addEventListener('gestureend', cancel, opts);
  document.addEventListener('touchstart', multiTouch, opts);
  document.addEventListener('touchmove', multiTouch, opts);
  document.addEventListener('wheel', ctrlWheel, opts);
  document.addEventListener('keydown', zoomKeys, opts);
}
