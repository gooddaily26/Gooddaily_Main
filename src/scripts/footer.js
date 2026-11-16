// Footer scene: a top curve that answers the scroll, staged reveals, star depth and the light on the closing wordmark.
import { onTick } from './smooth-scroll.js';

// Deepest dip the cap path can show, in resting curves. Matches --footer-cap-depth.
const CAP_DEPTH = 2.3;
const DIP_ENTRY = 2.05;
const DIP_FLOOR = 0.88;
const DIP_CEILING = 2.25;
// Share of the viewport height the footer travels while the dip relaxes.
const DIP_TRAVEL = 0.8;
// Extra dip per px/ms of scroll speed, its limits, and the time in ms it takes to follow.
const PULL_GAIN = 0.11;
const PULL_MIN = -0.12;
const PULL_MAX = 0.36;
const PULL_EASE = 160;
// Share of the viewport height the footer has to enter before the stars appear.
const ARRIVE_AT = 0.1;
// Share of the viewport height a block has to clear before it reveals, and the ms kept between blocks.
const REVEAL_LEAD = 0.12;
const BLOCK_GAP = 220;
// The horizon sits on the page end, so it reveals on a share of its own height instead.
const HORIZON_LEAD = 0.6;
// Star travel in curves at full depth.
const STAR_DRIFT = 0.3;
// Scroll distance before the page end, in wordmark heights, over which the horizon settles.
const SETTLE_SPAN = 2.6;
const CLOUD_LIFT = 40;
// Where the light falls on the wordmark, from 0 (left) to 1 (right): its travel over the last scroll,
// how far the pointer can pull it, and the time in ms it takes to follow.
const LIGHT_FROM = 0.2;
const LIGHT_TO = 0.36;
const LIGHT_REACH = 0.32;
const LIGHT_EASE = 700;
const PAGE_END = 4;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = (x) => x * x * (3 - 2 * x);
const mix = (from, to, amount) => from + (to - from) * amount;

let teardown = null;
let isStarted = false;

function setup(root) {
  const cap = root.querySelector('[data-footer-cap]');
  const word = root.querySelector('[data-footer-word]');
  const clouds = Array.from(root.querySelectorAll('[data-footer-cloud]'));
  const layers = Array.from(root.querySelectorAll('[data-footer-depth]')).map((element) => ({
    element,
    depth: Number(element.dataset.footerDepth) || 0,
  }));
  const blocks = Array.from(root.querySelectorAll('[data-footer-block]')).map((element) => ({
    element,
    name: element.dataset.footerBlock,
    top: 0,
    height: 0,
    shownAt: 0,
    isIn: false,
  }));
  const horizon = blocks.find((block) => block.name === 'horizon');

  if (!cap || !word || !horizon) return null;

  const controller = new AbortController();
  const { signal } = controller;
  const restart = () => start(true);

  reduceMotion.addEventListener('change', restart, { signal });
  finePointer.addEventListener('change', restart, { signal });

  if (reduceMotion.matches) return () => controller.abort();

  // Lenis drives the scroll on fine pointers, so scroll-linked transforms stay in step there.
  const isScrubbed = finePointer.matches;
  const written = new Map();
  const geo = { top: 0, height: 0, curve: 0, wordHeight: 0, maxScroll: 0 };

  let needsMeasure = true;
  let isResting = true;
  let isPlaying = false;
  let isArrived = false;
  let pull = 0;
  let light = LIGHT_FROM;
  let pointerX = -1;
  let focusedBlock = -1;

  const write = (element, property, value) => {
    let record = written.get(element);
    if (!record) {
      record = {};
      written.set(element, record);
    }
    if (record[property] === value) return;
    record[property] = value;
    element.style.setProperty(property, value);
  };

  const measure = () => {
    const scrollY = window.scrollY;
    const rect = root.getBoundingClientRect();

    needsMeasure = false;
    geo.top = rect.top + scrollY;
    geo.height = rect.height;
    geo.curve = cap.ownerSVGElement.getBoundingClientRect().height / CAP_DEPTH;
    geo.wordHeight = word.offsetHeight;
    geo.maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    blocks.forEach((block) => {
      const blockRect = block.element.getBoundingClientRect();
      block.top = blockRect.top + scrollY;
      block.height = blockRect.height;
    });
  };

  const setPlaying = (next) => {
    if (next === isPlaying) return;
    isPlaying = next;
    root.classList.toggle('is-playing', next);
  };

  const setArrived = (next) => {
    if (next === isArrived) return;
    isArrived = next;
    root.classList.toggle('is-arrived', next);
  };

  // Below the fold: everything returns to its hidden state, ready to play again.
  const rest = () => {
    if (isResting) return;
    isResting = true;
    pull = 0;
    focusedBlock = -1;
    setPlaying(false);
    setArrived(false);
    blocks.forEach((block) => {
      block.isIn = false;
      block.element.classList.remove('is-in');
    });
  };

  const renderCap = (state, entered) => {
    const arrival = smooth(clamp(entered / (state.height * DIP_TRAVEL)));
    const speed = state.velocity / Math.max(1, state.delta);
    const target = clamp(speed * PULL_GAIN, PULL_MIN, PULL_MAX);

    pull += (target - pull) * (1 - Math.exp(-state.delta / PULL_EASE));
    if (Math.abs(pull) < 0.0005 && target === 0) pull = 0;

    const dip = clamp(mix(DIP_ENTRY, 1, arrival) + pull, DIP_FLOOR, DIP_CEILING);
    write(cap, 'transform', `scaleY(${(dip / CAP_DEPTH).toFixed(4)})`);
  };

  const revealBlocks = (state, isAtEnd) => {
    let gate = 0;

    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (block.isIn) {
        gate = block.shownAt + BLOCK_GAP;
        continue;
      }

      const visible = state.scroll + state.height - block.top;
      const lead = block === horizon ? block.height * HORIZON_LEAD : state.height * REVEAL_LEAD;
      const isReached = isAtEnd || index <= focusedBlock || visible > lead;
      if (!isReached || state.time < gate) break;

      block.isIn = true;
      block.shownAt = state.time;
      block.element.classList.add('is-in');
      gate = state.time + BLOCK_GAP;
    }
  };

  // The last stretch of the page: clouds settle on the horizon and the light drifts across the wordmark.
  const renderHorizon = (state) => {
    const span = Math.min(geo.wordHeight * SETTLE_SPAN, geo.maxScroll);
    const settle = span > 0 ? clamp((state.scroll - (geo.maxScroll - span)) / span) : 1;
    if (settle === 0) return;

    if (isScrubbed) {
      const lift = (1 - smooth(settle)) * CLOUD_LIFT;
      clouds.forEach((cloud) => write(cloud, 'transform', `translate3d(0, ${lift.toFixed(1)}px, 0)`));
    }

    const reach = pointerX < 0 ? 0 : (pointerX / state.width - 0.5) * LIGHT_REACH;
    const target = clamp(mix(LIGHT_FROM, LIGHT_TO, settle) + reach, 0.04, 0.96);
    light += (target - light) * (1 - Math.exp(-state.delta / LIGHT_EASE));
    write(word, '--footer-light', light.toFixed(3));
  };

  const tick = (state) => {
    if (state.resized || needsMeasure) measure();

    const entered = state.scroll + state.height - geo.top;
    if (entered <= 0) {
      rest();
      return;
    }
    isResting = false;

    const isAtEnd = state.scroll >= geo.maxScroll - PAGE_END;

    setPlaying(true);
    if (entered > state.height * ARRIVE_AT || isAtEnd) setArrived(true);
    renderCap(state, entered);
    revealBlocks(state, isAtEnd);
    renderHorizon(state);

    if (isScrubbed) {
      const drift = (1 - clamp(entered / geo.height)) * geo.curve * STAR_DRIFT;
      layers.forEach(({ element, depth }) => {
        write(element, 'transform', `translate3d(0, ${(-drift * depth).toFixed(1)}px, 0)`);
      });
    }
  };

  const observer = 'ResizeObserver' in window ? new ResizeObserver(() => { needsMeasure = true; }) : null;
  observer?.observe(root);

  // Keyboard focus can land on a link before its block has scrolled far enough to reveal.
  root.addEventListener('focusin', (event) => {
    const index = blocks.findIndex((block) => event.target instanceof Node && block.element.contains(event.target));
    focusedBlock = Math.max(focusedBlock, index);
  }, { signal });

  if (isScrubbed) {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse') pointerX = event.clientX;
    }, { passive: true, signal });
  }

  // The hidden states apply at once, without playing the transitions backwards.
  root.classList.add('is-resetting', 'is-live');
  void root.offsetWidth;
  root.classList.remove('is-resetting');

  const unsubscribe = onTick(tick);

  return () => {
    unsubscribe();
    controller.abort();
    observer?.disconnect();

    written.forEach((record, element) => {
      Object.keys(record).forEach((property) => element.style.removeProperty(property));
    });
    root.classList.remove('is-live', 'is-playing', 'is-arrived');
    blocks.forEach((block) => block.element.classList.remove('is-in'));
  };
}

function start(force = false) {
  if (isStarted && !force) return;
  isStarted = true;

  teardown?.();
  teardown = null;

  const root = document.querySelector('[data-footer]');
  if (root) teardown = setup(root);
}

document.addEventListener('astro:after-swap', () => {
  isStarted = false;
});
document.addEventListener('astro:page-load', () => start());
if (document.readyState !== 'loading') start();
