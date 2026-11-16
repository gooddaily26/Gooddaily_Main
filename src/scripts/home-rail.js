// Home rail: the section gauge on the left edge. Marks the current section, moves the pointer with the page
// and gives every tick the tone of the section lying beneath it.
import { onTick, scrollToPosition } from './smooth-scroll.js';

// Ticks per section, matching the markup.
const DIVISION = 10;
// Share of the viewport height a section top has to clear before that section counts as current,
// and the largest share of the section before it that this stretch may take.
const LANDING = 0.36;
const LANDING_SHARE = 0.5;
// Time in ms the pointer takes to follow the page, and the longest frame gap it makes up for in one step.
const FOLLOW = 130;
const FOLLOW_GAP = 400;
const SETTLED = 0.004;
// Ticks either side of the pointer that swell, and how much the fine and half ticks grow.
const SWELL_REACH = 3;
const SWELL_FINE = 0.7;
const SWELL_HALF = 0.32;
// A tone set by the section itself runs down the scale: each tick waits this many ms longer than the one above.
const CASCADE_STEP = 7;
// White only reads on the darker ground, so the turn to white starts this many ms late and lets the ground arrive first.
const WHITE_LEAD = 280;
// Time in ms after the last wait before the waits are taken off again.
const CASCADE_REST = 600;
// Distance below the footer top at which its curved edge meets the rail.
const FOOTER_EDGE = 12;
// Space kept between the labels and the page content: a full gutter beside the names, less beside a bare index.
const NAME_CLEARANCE = 24;
const CLEARANCE = 12;
// Scroll distance in px that counts as the visitor having started to scroll.
const SCROLL_START = 4;
// Time in ms after the rail appears before the labels open, and before the draw-in stagger is dropped.
const LABEL_WAIT = 640;
const DRAWN_AFTER = 1500;
// Jump time in seconds: a base plus a share that grows with the distance up to JUMP_REACH px.
// The clicked section stays current for that time plus JUMP_SLACK ms at most.
const JUMP_BASE = 0.9;
const JUMP_SPAN = 0.7;
const JUMP_REACH = 8000;
const JUMP_SLACK = 600;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

let teardown = null;

// Top of an element where it lies in the page; a sticky one is measured unstuck.
function naturalTop(element) {
  if (getComputedStyle(element).position !== 'sticky') return element.getBoundingClientRect().top;

  element.style.position = 'static';
  const top = element.getBoundingClientRect().top;
  element.style.position = '';
  return top;
}

function setup(root, canAnimate) {
  const pointer = root.querySelector('[data-rail-pointer]');
  const ticks = Array.from(root.querySelectorAll('[data-rail-tick]'));
  const sections = Array.from(root.querySelectorAll('[data-rail-link]')).map((link) => ({
    link,
    target: document.querySelector(link.dataset.railTarget),
    label: link.querySelector('.home-rail__label'),
    index: link.querySelector('[data-rail-index]'),
    name: link.querySelector('[data-rail-name]'),
    top: 0,
    start: 0,
    host: null,
    isTucked: false,
    isDark: false,
    isHovered: false,
    isFocused: false,
  }));
  const content = document.querySelector('.page-home .container');
  if (!pointer || !content || !sections.length || sections.some((section) => !section.target)) return null;

  // A section may sit inside another one of the list, as About does inside the dial section.
  sections.forEach((section) => {
    section.host = sections.find((other) => other !== section && other.target.contains(section.target)) || null;
  });

  const hero = document.querySelector('[data-hero]');
  const footer = document.querySelector('.site-footer');
  // A long tick takes its tone on the link, so the label beside it turns with it.
  const toneNodes = ticks.map((tick) => tick.closest('[data-rail-link]') || tick);
  const tickDark = ticks.map(() => false);
  const swell = ticks.map(() => 1);
  const bounds = [];
  const splits = [];
  const controller = new AbortController();
  const { signal } = controller;

  const zoneDark = [];
  let isOn = false;
  let isShown = false;
  let canLabel = false;
  let hasNames = false;
  let hasScrolled = false;
  let isHeld = false;
  let isIntroDone = !hero || hero.classList.contains('is-intro-done');
  let isToneStale = true;
  let isCascade = false;
  let hasWaits = false;
  let isPointerDark = false;
  let current = -1;
  let jump = null;
  let step = 6;
  let railTop = 0;
  let railMiddle = 0;
  let footerTop = Infinity;
  let endAt = Infinity;
  let maxScroll = 0;
  let position = -1;
  let followedAt = 0;
  let swellFrom = 0;
  let swellTo = -1;
  let lastWidth = 0;
  let lastHeight = 0;
  let lastEdge = -1;
  let labelTimer = 0;
  let drawnTimer = 0;
  let waitTimer = 0;

  function readTones() {
    sections.forEach((section) => {
      section.isDark = section.target.getAttribute('data-rail-tone') === 'dark';
    });
    isToneStale = true;
  }

  // A nested section that is tucked under the content before it stays covered until it lands at the
  // top of the viewport, so until then its stretch of the scale takes the tone of the section around it.
  function isZoneDark(index, scroll) {
    const section = sections[index];
    if (!section) return true;
    return section.isTucked && scroll < section.top ? section.host.isDark : section.isDark;
  }

  function labelEdge() {
    return sections.reduce((edge, section) => Math.max(edge, section.label.getBoundingClientRect().right), 0);
  }

  // Picks the widest layout whose labels stay clear of the page content, or none at all.
  function fit(state) {
    const contentRect = content.getBoundingClientRect();
    if (state.width === lastWidth && state.height === lastHeight && contentRect.left === lastEdge) return isOn;
    lastWidth = state.width;
    lastHeight = state.height;
    lastEdge = contentRect.left;

    root.removeAttribute('data-rail-fit');
    root.style.removeProperty('--rail-step');
    const style = window.getComputedStyle(root);
    if (style.display === 'none') return false;

    // A whole number of device pixels per step keeps the ticks evenly spaced at any zoom.
    const ratio = window.devicePixelRatio || 1;
    const authored = parseFloat(style.getPropertyValue('--rail-step'));
    const snapped = Math.round(authored * ratio) / ratio;
    if (snapped > 0 && snapped !== authored) root.style.setProperty('--rail-step', `${snapped}px`);

    const free = contentRect.left + parseFloat(window.getComputedStyle(content).paddingLeft);
    const showsNames = () => window.getComputedStyle(sections[0].name).position !== 'absolute';
    if (showsNames() && labelEdge() + NAME_CLEARANCE > free) root.setAttribute('data-rail-fit', 'compact');
    if (!showsNames() && labelEdge() + CLEARANCE > free) {
      root.setAttribute('data-rail-fit', 'none');
      return false;
    }

    hasNames = showsNames();
    return true;
  }

  function measure(state) {
    isOn = fit(state);
    if (!isOn) return;

    const scroll = window.scrollY;
    const railRect = root.getBoundingClientRect();
    step = railRect.height / (ticks.length - 1);
    railTop = railRect.top;
    railMiddle = railRect.top + railRect.height / 2;
    maxScroll = Math.max(0, document.documentElement.scrollHeight - state.height);
    footerTop = footer ? footer.getBoundingClientRect().top + scroll : Infinity;

    sections.forEach((section, index) => {
      section.top = naturalTop(section.target) + scroll;
      const before = sections[index - 1];
      section.start = before
        ? section.top - Math.min(state.height * LANDING, (section.top - before.top) * LANDING_SHARE)
        : -Infinity;

      section.isTucked = false;
      if (!section.host) return;
      let branch = section.target;
      while (branch.parentElement && branch.parentElement !== section.host.target) branch = branch.parentElement;
      const lead = branch.previousElementSibling;
      section.isTucked = Boolean(lead) && branch.getBoundingClientRect().top < lead.getBoundingClientRect().bottom - 1;
    });

    // The rail steps back once the footer reaches its middle; the last section runs the pointer to that point.
    endAt = footerTop - railMiddle;
    bounds.length = 0;
    sections.slice(1).forEach((section) => bounds.push(section.top));
    bounds.push(footerTop + FOOTER_EDGE);
    isToneStale = true;
    syncLabels();
  }

  function setPart(part, isWanted) {
    if (!canAnimate) return;
    const isVisible = part.classList.contains('is-on');
    if (isWanted === isVisible) return;
    part.classList.toggle('is-on', isWanted);
    part.classList.toggle('is-out', !isWanted);
  }

  function syncLabels() {
    sections.forEach((section, index) => {
      const isPeeked = section.isHovered || section.isFocused;
      const isCurrent = index === current;
      setPart(section.index, canLabel && (isCurrent || isPeeked));
      setPart(section.name, canLabel && (isPeeked || (isCurrent && hasNames)));
    });
  }

  function setCurrent(next) {
    if (next === current) return;
    const last = sections[current];
    if (last) {
      last.link.classList.remove('is-current');
      last.link.removeAttribute('aria-current');
    }
    current = next;
    sections[next].link.classList.add('is-current');
    sections[next].link.setAttribute('aria-current', 'location');
    syncLabels();
  }

  function setShown(next) {
    if (next === isShown) return;
    isShown = next;
    root.classList.toggle('is-shown', next);
    window.clearTimeout(labelTimer);
    window.clearTimeout(drawnTimer);

    if (!next) {
      canLabel = false;
      root.classList.remove('is-drawn');
      syncLabels();
      return;
    }

    labelTimer = window.setTimeout(() => {
      canLabel = true;
      syncLabels();
    }, canAnimate ? LABEL_WAIT : 0);
    drawnTimer = window.setTimeout(() => root.classList.add('is-drawn'), canAnimate ? DRAWN_AFTER : 0);
  }

  // Pointer position in ticks. It leaves a long tick when its section lands at the top of the viewport
  // and reaches the next one as that section becomes current, then rests there while it lands.
  function pointerGoal(scroll) {
    let index = 0;
    for (let next = 1; next < sections.length; next += 1) {
      if (scroll >= sections[next].top) index = next;
    }

    const from = sections[index].top;
    const after = sections[index + 1];
    const to = after ? after.start : Math.max(endAt, from + 1);
    return (index + clamp((scroll - from) / Math.max(1, to - from))) * DIVISION;
  }

  function swellTicks() {
    const from = Math.max(0, Math.ceil(position - SWELL_REACH));
    const to = Math.min(ticks.length - 1, Math.floor(position + SWELL_REACH));

    for (let index = swellFrom; index <= swellTo; index += 1) {
      if ((index < from || index > to) && swell[index] !== 1) {
        swell[index] = 1;
        ticks[index].style.transform = '';
      }
    }

    for (let index = from; index <= to; index += 1) {
      const notch = index % DIVISION;
      if (notch === 0) continue;

      const distance = Math.abs(index - position) / SWELL_REACH;
      const lift = distance >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * distance);
      const scale = 1 + (notch === DIVISION / 2 ? SWELL_HALF : SWELL_FINE) * lift;
      if (Math.abs(scale - swell[index]) < 0.004) continue;
      swell[index] = scale;
      ticks[index].style.transform = `scaleX(${scale.toFixed(3)})`;
    }

    swellFrom = from;
    swellTo = to;
  }

  function movePointer(state, scroll) {
    const goal = pointerGoal(scroll);
    // The follow runs on real elapsed time, so the pointer keeps up when frames come slowly.
    const elapsed = followedAt ? Math.min(FOLLOW_GAP, state.time - followedAt) : state.delta;
    followedAt = state.time;
    if (position === goal) return;

    if (position < 0) {
      position = goal;
    } else {
      position += (goal - position) * (1 - Math.exp(-elapsed / FOLLOW));
      if (Math.abs(goal - position) < SETTLED) position = goal;
    }

    // At rest the pointer sits on a half pixel at most, so its edges stay sharp.
    const offset = position === goal ? Math.round(position * step * 2) / 2 : position * step;
    pointer.style.transform = `translate3d(0, ${offset.toFixed(2)}px, 0)`;
    swellTicks();
  }

  function setWait(node, wait, isDark) {
    node.style.setProperty('--rail-wait', `${wait + (isDark ? WHITE_LEAD : 0)}ms`);
    hasWaits = true;
  }

  function clearWaits() {
    window.clearTimeout(waitTimer);
    if (!hasWaits) return;
    toneNodes.forEach((node) => node.style.removeProperty('--rail-wait'));
    pointer.style.removeProperty('--rail-wait');
    hasWaits = false;
  }

  // Finds how many ticks sit above each section boundary and repaints tones only when that changes.
  function paintTones(scroll) {
    let isChanged = isToneStale;
    for (let index = 0; index <= sections.length; index += 1) {
      const isDark = isZoneDark(index, scroll);
      if (isDark !== zoneDark[index]) {
        zoneDark[index] = isDark;
        isChanged = true;
      }
    }
    for (let index = 0; index < bounds.length; index += 1) {
      const split = clamp(Math.ceil((bounds[index] - scroll - railTop) / step), 0, ticks.length);
      if (split !== splits[index]) {
        splits[index] = split;
        isChanged = true;
      }
    }

    // A tone set by the section itself runs down the scale; one crossed by scrolling turns on the spot.
    if (isChanged && !isCascade) clearWaits();

    const reading = Math.max(0, position);
    let zone = 0;
    let wait = 0;
    let pointerWait = 0;
    if (isChanged) {
      for (let index = 0; index < ticks.length; index += 1) {
        while (zone < bounds.length && splits[zone] <= index) zone += 1;
        if (index <= reading) pointerWait = wait;
        const isDark = zoneDark[zone];
        if (isDark === tickDark[index]) continue;
        tickDark[index] = isDark;
        toneNodes[index].classList.toggle('is-inverse', isDark);
        if (isCascade) {
          setWait(toneNodes[index], wait, isDark);
          wait += CASCADE_STEP;
        }
      }
    }

    zone = 0;
    while (zone < bounds.length && splits[zone] <= reading) zone += 1;
    if (zoneDark[zone] !== isPointerDark) {
      isPointerDark = zoneDark[zone];
      pointer.classList.toggle('is-inverse', isPointerDark);
      if (isCascade) setWait(pointer, pointerWait, isPointerDark);
      else pointer.style.removeProperty('--rail-wait');
    }

    if (isCascade) {
      window.clearTimeout(waitTimer);
      waitTimer = window.setTimeout(clearWaits, wait + WHITE_LEAD + CASCADE_REST);
    }
    isToneStale = false;
    isCascade = false;
  }

  function update(state) {
    if (state.resized) measure(state);
    if (!isOn) return;

    const scroll = state.scroll;
    if (scroll > SCROLL_START) hasScrolled = true;

    let next = 0;
    for (let index = 1; index < sections.length; index += 1) {
      if (scroll >= sections[index].start) next = index;
    }
    if (jump) {
      if (Math.abs(scroll - jump.goal) < 2 || state.time > jump.until) jump = null;
      else next = jump.index;
    }
    setCurrent(next);

    // Keyboard focus on a tick brings the rail out wherever the page is.
    setShown(isHeld || ((isIntroDone || hasScrolled) && scroll < endAt));

    if (canAnimate) movePointer(state, scroll);
    paintTones(scroll);
  }

  // The section becomes current at once and stays so until the page arrives. Returns false when the
  // page is already there.
  function jumpTo(index) {
    const goal = clamp(Math.round(sections[index].top), 0, maxScroll);
    const distance = Math.abs(goal - window.scrollY);
    setCurrent(index);
    if (distance < 1) return false;

    const duration = JUMP_BASE + JUMP_SPAN * clamp(distance / JUMP_REACH);
    jump = { index, goal, until: window.performance.now() + duration * 1000 + JUMP_SLACK };
    scrollToPosition(goal, { duration, lock: true, force: true });
    return true;
  }

  sections.forEach((section, index) => {
    section.link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!isOn) return;
      event.preventDefault();
      // The smooth scroller answers same-page links with a run of its own. A locked jump keeps it out;
      // with no jump to make, the click is kept from it instead.
      if (!jumpTo(index)) event.stopPropagation();
    }, { signal });
    section.link.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'mouse') return;
      section.isHovered = true;
      syncLabels();
    }, { signal });
    section.link.addEventListener('pointerleave', () => {
      section.isHovered = false;
      syncLabels();
    }, { signal });
    section.link.addEventListener('focus', () => {
      section.isFocused = section.link.matches(':focus-visible');
      isHeld = section.isFocused;
      syncLabels();
    }, { signal });
    section.link.addEventListener('blur', () => {
      section.isFocused = false;
      isHeld = false;
      syncLabels();
    }, { signal });
  });

  const toneObserver = new MutationObserver(() => {
    readTones();
    isCascade = true;
  });
  sections.forEach((section) => {
    toneObserver.observe(section.target, { attributes: true, attributeFilter: ['data-rail-tone'] });
  });

  let introObserver = null;
  if (!isIntroDone) {
    introObserver = new MutationObserver(() => {
      if (!hero.classList.contains('is-intro-done')) return;
      isIntroDone = true;
      introObserver.disconnect();
    });
    introObserver.observe(hero, { attributes: true, attributeFilter: ['class'] });
  }

  readTones();
  root.classList.add('is-live');
  const unsubscribe = onTick(update);

  return () => {
    unsubscribe();
    controller.abort();
    toneObserver.disconnect();
    introObserver?.disconnect();
    window.clearTimeout(labelTimer);
    window.clearTimeout(drawnTimer);
    window.clearTimeout(waitTimer);

    root.classList.remove('is-live', 'is-shown', 'is-drawn');
    root.removeAttribute('data-rail-fit');
    root.style.removeProperty('--rail-step');
    pointer.classList.remove('is-inverse');
    pointer.style.removeProperty('transform');
    pointer.style.removeProperty('--rail-wait');
    ticks.forEach((tick) => tick.style.removeProperty('transform'));
    toneNodes.forEach((node) => {
      node.classList.remove('is-inverse');
      node.style.removeProperty('--rail-wait');
    });
    sections.forEach((section) => {
      section.link.classList.remove('is-current');
      section.link.removeAttribute('aria-current');
      section.index.classList.remove('is-on', 'is-out');
      section.name.classList.remove('is-on', 'is-out');
    });
  };
}

function init() {
  if (teardown) teardown();
  teardown = null;

  const root = document.querySelector('[data-rail]');
  if (!root) return;

  const canAnimate = document.documentElement.classList.contains('has-motion') && !reduceMotion.matches;
  teardown = setup(root, canAnimate);
}

let isReady = false;
const initOnce = () => {
  if (isReady) return;
  isReady = true;
  init();
};

document.addEventListener('astro:after-swap', () => {
  isReady = false;
});
document.addEventListener('astro:page-load', initOnce);
reduceMotion.addEventListener('change', () => window.setTimeout(init, 0));
if (document.readyState !== 'loading') initOnce();
