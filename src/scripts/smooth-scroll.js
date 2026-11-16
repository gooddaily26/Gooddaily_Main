// Smooth scrolling and the shared frame loop used by every scroll-linked animation.
import Lenis from 'lenis';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const desktopPointer = window.matchMedia('(hover: hover) and (pointer: fine)');

const subscribers = new Map();
const state = {
  scroll: window.scrollY,
  velocity: 0,
  width: window.innerWidth,
  height: window.innerHeight,
  time: 0,
  delta: 16.7,
  resized: true,
};

let lenis;
let lastTime = 0;
let lastScroll = window.scrollY;

function frame(time) {
  window.requestAnimationFrame(frame);

  lenis?.raf(time);

  const scroll = lenis ? lenis.scroll : window.scrollY;
  state.delta = lastTime ? Math.min(64, time - lastTime) : 16.7;
  state.time = time;
  state.velocity = scroll - lastScroll;
  state.scroll = scroll;
  lastTime = time;
  lastScroll = scroll;

  subscribers.forEach((isFirst, update) => {
    if (isFirst) {
      subscribers.set(update, false);
      update({ ...state, resized: true });
      return;
    }
    update(state);
  });
  state.resized = false;
}

function syncSmoothScroll() {
  const shouldSmooth = !reduceMotion.matches && desktopPointer.matches;

  if (!shouldSmooth) {
    lenis?.destroy();
    lenis = undefined;
    return;
  }

  if (lenis) return;

  lenis = new Lenis({
    lerp: 0.11,
    wheelMultiplier: 1,
    smoothWheel: true,
    syncTouch: false,
    anchors: true,
  });
}

// Runs the callback once per frame with the shared scroll state. Returns an unsubscribe function.
export function onTick(update) {
  subscribers.set(update, true);
  return () => subscribers.delete(update);
}

export function getScrollState() {
  return state;
}

export function scrollToPosition(target, options = {}) {
  if (lenis) {
    lenis.scrollTo(target, { duration: 1.1, ...options });
    return;
  }

  const top = typeof target === 'number' ? target : target.getBoundingClientRect().top + window.scrollY;
  window.scrollTo({ top, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

window.addEventListener('resize', () => {
  state.width = window.innerWidth;
  state.height = window.innerHeight;
  state.resized = true;
}, { passive: true });

const markResized = () => {
  state.resized = true;
};

const bodyObserver = 'ResizeObserver' in window ? new ResizeObserver(markResized) : undefined;
bodyObserver?.observe(document.body);

document.addEventListener('astro:after-swap', () => {
  bodyObserver?.disconnect();
  bodyObserver?.observe(document.body);
  markResized();
});
window.addEventListener('load', markResized);
document.fonts?.ready.then(markResized);

document.addEventListener('gooddaily:scroll-top', () => {
  scrollToPosition(0, {
    duration: 1.05,
    easing: (t) => (t < 0.42 ? 6.75 * t * t * t : 1 - Math.pow(1 - t, 5)),
    force: true,
    lock: true,
  });
});

reduceMotion.addEventListener('change', syncSmoothScroll);
desktopPointer.addEventListener('change', syncSmoothScroll);

syncSmoothScroll();
window.requestAnimationFrame(frame);
