// Home flow ring: a pinned dial stepped by page scroll, on a ground that turns from white to sky when the
// route butterfly lands in the dial, and opens down the middle like a gate at the end to let the next
// section through.
import { onTick, scrollToPosition } from './smooth-scroll.js';

// Shared with the route above: the flow says where the dial centre is and at which scroll position the
// butterfly is due there; the route says whether it flies that leg and whether it has landed.
export const ringLink = {
  isLive: false,
  isSet: false,
  x: 0,
  y: 0,
  restY: 0,
  radius: 0,
  dueAt: 0,
  hasPilot: false,
  isLanded: null,
};

const STEP_COUNT = 4;
const CLOSED = STEP_COUNT + 1;
// The pinned run is five turns of the dial plus half a step of dwell at each end.
const RUN_STEPS = CLOSED + 1;
const SETTLE_RATE = 12;
const GEAR_RATE = 15;
const SETTLED = 0.0005;
const GEAR_REST = 0.2;
const REST_SPEED = 40;
const REST_TIME = 90;
const SWITCH_SLACK = 0.04;
const PICK_TIME = 0.9;
const DRAW_TIME = 1700;
const HALO_ABOVE = 0.22;
const HALO_BELOW = 0.1;
const ARRIVE_INSET = 16;
const WIND_ANGLE = 48;
const WIND_TIME = 1400;
const FIT_HEIGHT = 600;
// Without a butterfly to wait for, the ground turns once the ring centre is this far past the bottom of
// the viewport, either way.
const GROUND_SLACK = 24;
// The butterfly is due in the dial this share of the viewport before the stage is pinned.
const LAND_BEFORE = 0.1;
const TURN_TIME = 950;
const INK_AT = 520;
const INK_BACK_AT = 320;
const INK_TIME = 100;
const PARK_AFTER = 0.25;
const FINISH_AFTER = 0.6;
const DROP_BEFORE = 2;
// The dial is unsealed this many steps before it starts to open; the opening ends short of the run so
// that a jump to the section behind it lands on a fully open gate.
const SEAL_BEFORE = 0.3;
const OPEN_DWELL = 120;
// Space between the closing line and the summary under it, in px.
const SUMMARY_GAP = 26;
// Summary notes on the wide stage: gap under the heading, clearance from the ring, side margin and widths.
const NOTE_GAP = 8;
const NOTE_CLEARANCE = 34;
const NOTE_MARGIN = 84;
const NOTE_MIN = 150;
const NOTE_MAX = 250;
const OPEN_DWELL_MAX = 0.6;
// The first part of the opening unlocks the gate: the dial takes an eighth of a turn so that no node
// sits on the seam, and the seam is drawn; the doors move over the rest.
const OPEN_UNLOCK = 0.2;
const OPEN_TWIST = -45;
const OPEN_CURVE = 1.6;
const LEAF_SIZE = 50;
const TONE_INSET = 80;
const COUNT_GAP = 0.024;
const CENTRE_VARS = ['--flow-title-shift', '--flow-closing-shift', '--flow-count-top', '--flow-steps-top', '--flow-desc-slot'];
const CLOSE_SCALE_MIN = 0.45;
const LABEL_GAP = 10;
const LABEL_ANGLES = [79, 90, 101, 270, 439];
const ENTER_ORDER = [0, 1, 2, 1];
const MOTES = [
  { orbit: 0, angle: 40, speed: 0.0021, drift: 24, window: [-1, 0, 0.76, 0.89] },
  { orbit: 0, angle: 118, speed: 0.0021, drift: 24, window: [-1, 0, 0.76, 0.89] },
  { orbit: 0, angle: 262, speed: 0.0021, drift: 24, window: [-1, 0, 0.76, 0.89] },
  { orbit: 1, angle: 100, speed: 0.0013, drift: 14, window: [0.14, 0.27, 0.65, 0.78] },
  { orbit: 1, angle: 262, speed: 0.0013, drift: 14, window: [0.14, 0.27, 0.65, 0.78] },
];

const wideQuery = window.matchMedia('(min-width: 1025px) and (min-height: 720px)');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = (x) => x * x * (3 - 2 * x);
const mix = (from, to, amount) => from + (to - from) * amount;
const wrap = (value, size) => ((value % size) + size) % size;
const radians = (degrees) => (degrees * Math.PI) / 180;

// Holds the dial on each whole step for a stretch of scroll and turns it in between.
const detent = (position) => {
  const whole = Math.floor(position);
  return whole + smooth(clamp((position - whole - GEAR_REST) / (1 - GEAR_REST * 2)));
};

// The stacked stage needs a minimum height; the small viewport height stays put while browser bars move.
const fitsStage = () => {
  if (wideQuery.matches) return true;

  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100vh;height:100svh;visibility:hidden';
  document.body.appendChild(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height >= FIT_HEIGHT;
};

let teardown = null;
let isStarted = false;

function setup(root) {
  const find = (selector) => root.querySelector(selector);
  const findAll = (selector) => Array.from(root.querySelectorAll(selector));

  const backdrop = document.querySelector('[data-flow-backdrop]');
  const sky = find('[data-flow-sky]');
  const track = find('[data-flow-track]');
  const stage = find('[data-flow-stage]');
  const reveal = find('[data-flow-reveal]');
  const summary = find('[data-flow-summary]');
  const nav = find('.home-flow__nav');
  const intro = find('[data-flow-intro]');
  const ring = find('[data-flow-ring]');
  const rim = find('[data-flow-rim]');
  const dial = find('[data-flow-dial]');
  const progress = find('[data-flow-progress]');
  const count = find('[data-flow-count]');
  const digits = find('[data-flow-digits]');
  const closing = find('[data-flow-closing]');
  const orbits = findAll('[data-flow-orbit]');
  const nodes = findAll('[data-flow-node]');
  const turns = findAll('[data-flow-turn]');
  const picks = findAll('[data-flow-pick]');
  const labels = findAll('[data-flow-label]');
  const steps = findAll('[data-flow-step]');
  const dots = findAll('[data-flow-dot]');
  const motes = findAll('[data-flow-mote]');
  const leaves = findAll('[data-flow-leaf]');
  const edges = findAll('[data-flow-edge]');
  const arcs = findAll('[data-flow-arc]');

  if (!backdrop || !sky || !track || !stage || !reveal || !intro || !ring || !dial || !progress || nodes.length !== STEP_COUNT) return null;

  // The section behind the gate holds still at the middle of the viewport while the doors part
  // (sticky positioning, sized from --flow-guest).
  const guest = reveal.firstElementChild;

  const controller = new AbortController();
  const { signal } = controller;
  const restart = () => start(true);

  reduceMotion.addEventListener('change', restart, { signal });
  wideQuery.addEventListener('change', restart, { signal });

  const canAnimate = document.documentElement.classList.contains('has-motion') && !reduceMotion.matches;
  const isLive = canAnimate && fitsStage();

  root.classList.toggle('is-live', isLive);
  root.classList.toggle('is-sealed', isLive);
  if (!isLive) {
    // The static section is sky blue down to the end of its track; what follows it is white.
    let top = 0;
    let bottom = 0;
    let isStale = true;
    const sizes = 'ResizeObserver' in window ? new ResizeObserver(() => { isStale = true; }) : null;
    const stop = onTick((state) => {
      if (isStale || state.resized) {
        const rect = track.getBoundingClientRect();
        isStale = false;
        top = rect.top + window.scrollY;
        bottom = top + rect.height;
      }

      const line = state.scroll + state.height / 2;
      if (line > top && line < bottom) root.dataset.railTone = 'dark';
      else root.removeAttribute('data-rail-tone');
    });

    sizes?.observe(document.body);
    if (canAnimate) {
      window.addEventListener('resize', () => {
        if (fitsStage()) restart();
      }, { signal });
    }
    return () => {
      stop();
      sizes?.disconnect();
      controller.abort();
      root.removeAttribute('data-rail-tone');
    };
  }

  const wide = wideQuery.matches;
  const written = new Map();
  const pen = document.createElement('canvas').getContext('2d');
  const geo = {
    viewHeight: 0,
    top: 0,
    bottom: 0,
    pinTop: 0,
    run: 0,
    open: 0,
    dwell: OPEN_DWELL,
    step: 1,
    ringOffset: 0,
    centreX: 0,
    radius: 0,
    node: 0,
    cover: 0,
    leafScale: 1,
    toneGap: 0,
    orbits: [],
    labelWidths: [],
    labelHeight: 0,
  };

  let target = 0;
  let gear = 0;
  let t = 0;
  let lagA = 0;
  let lagB = 0;
  let rest = REST_TIME;
  let wind = 0;
  let windFrom = 0;
  let windSign = 1;
  let opened = -1;
  let gate = 0;
  let twist = 0;
  let rendered = NaN;
  let renderedWind = 0;
  let shown = -1;
  let current = -1;
  let turnedAt = -Infinity;
  let needsMeasure = true;
  let needsSync = true;
  let needsSeat = true;
  let isAway = true;
  let isEntered = false;
  let isSky = false;
  let isSkyShown = false;
  let isInkLight = false;
  let isParked = false;
  let isDropped = false;
  let isSealed = true;
  let isScrubbing = false;
  let isMoving = false;
  let isComplete = false;
  let drawAt = 0;

  const write = (element, property, value) => {
    if (!element) return;
    let record = written.get(element);
    if (!record) {
      record = {};
      written.set(element, record);
    }
    if (record[property] === value) return;
    record[property] = value;
    element.style[property] = value;
  };

  // Layout offsets inside the stage, which transforms on the way do not disturb.
  const placeInStage = (element) => {
    let top = 0;
    let left = 0;
    for (let node = element; node && node !== stage; node = node.offsetParent) {
      top += node.offsetTop;
      left += node.offsetLeft;
    }
    return { top, left };
  };

  // Space between the edges of an element's line box and the ink of its glyphs, taken from the font.
  const inkSlack = (element) => {
    const style = getComputedStyle(element);
    const size = parseFloat(style.fontSize);
    const line = parseFloat(style.lineHeight) || size * 1.2;

    // Commas hang below the line and are left out, as the last line seldom carries one.
    pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const metrics = pen.measureText(element.textContent.replace(/,/g, '').trim());
    const lead = (line - metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
    return {
      top: lead + metrics.fontBoundingBoxAscent - metrics.actualBoundingBoxAscent,
      bottom: lead + metrics.fontBoundingBoxDescent - metrics.actualBoundingBoxDescent,
    };
  };

  // On the wide stage everything shown in the dial centre is placed by its ink, so that each state's
  // block sits on the ring centre whatever its line heights and hidden lines are.
  const centreContent = (ringTop, size) => {
    const topOf = (element) => placeInStage(element).top - ringTop;
    const centre = size / 2;
    // The title block is hung from the centre by half its own height, which layout offsets leave out.
    const shiftFor = (first, last) => {
      const from = topOf(first) + inkSlack(first).top;
      const to = topOf(last) + last.offsetHeight - inkSlack(last).bottom;
      return centre - (from + to) / 2 + intro.offsetHeight / 2;
    };

    const place = (name, value) => {
      if (Number.isFinite(value)) stage.style.setProperty(name, `${value.toFixed(1)}px`);
    };

    CENTRE_VARS.forEach((name) => stage.style.removeProperty(name));

    const lead = intro.querySelector('.home-flow__lead-in .home-flow__rise');
    const lines = intro.querySelectorAll('.home-flow__main .home-flow__rise');
    const sub = intro.querySelector('.home-flow__sub');
    if (lead && sub && lines.length) {
      place('--flow-title-shift', shiftFor(lead, sub));
      place('--flow-closing-shift', shiftFor(lines[0], lines[lines.length - 1]));
    }

    // Every step gets the same slot for its description, so the block keeps its height between steps.
    const descs = steps.map((step) => step.querySelector('.home-flow__desc')).filter(Boolean);
    const range = document.createRange();
    const rows = descs.map((desc) => {
      range.selectNodeContents(desc);
      return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
    });
    const row = descs.length ? parseFloat(getComputedStyle(descs[0]).lineHeight) : 0;
    place('--flow-desc-slot', Math.max(1, ...rows) * row);

    const digits = count?.querySelector('.home-flow__count-number');
    const link = steps[0]?.querySelector('.home-flow__service');
    if (!digits || !link) return;

    const head = count.firstElementChild.offsetHeight;
    const slack = inkSlack(digits).top;
    const gap = size * COUNT_GAP;
    const body = placeInStage(link).top + link.offsetHeight - placeInStage(steps[0]).top;
    const top = centre - (head - slack + gap + body) / 2 - slack;

    if (!Number.isFinite(top)) return;
    place('--flow-count-top', top);
    place('--flow-steps-top', top + head + gap);
  };

  const measure = () => {
    const scrollY = window.scrollY;
    const trackRect = track.getBoundingClientRect();
    const size = ring.offsetWidth;
    const place = placeInStage(ring);

    if (wide) centreContent(place.top, size);

    const stageHeight = stage.offsetHeight;
    const stageWidth = stage.offsetWidth;
    const pad = parseFloat(getComputedStyle(stage).paddingTop) || 0;
    const summaryHeight = summary?.offsetHeight ?? 0;

    geo.viewHeight = window.innerHeight;
    geo.top = trackRect.top + scrollY;
    geo.bottom = geo.top + trackRect.height;
    geo.pinTop = geo.top;
    geo.open = parseFloat(getComputedStyle(reveal, '::before').height) || 0;

    // An anchor jump to the revealed section stops short of its top by the page's scroll offsets.
    const landing = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0)
      + (guest ? parseFloat(getComputedStyle(guest).scrollMarginTop) || 0 : 0);
    geo.dwell = Math.min(geo.open * OPEN_DWELL_MAX, Math.max(OPEN_DWELL, landing + 24));
    geo.run = Math.max(1, track.offsetHeight - stageHeight - geo.open);
    geo.step = geo.run / RUN_STEPS;
    geo.ringOffset = place.top;
    geo.radius = size / 2;
    geo.node = picks[0]?.offsetWidth ?? 0;
    geo.orbits = orbits.map((orbit) => orbit.offsetWidth / 2);
    geo.labelWidths = labels.map((label) => label.firstElementChild?.offsetWidth ?? 0);
    geo.labelHeight = labels[0]?.firstElementChild?.offsetHeight ?? 0;

    // In the closing state the summary joins the closing line. On the wide stage the dial stays put: the
    // middle note sits under the line inside it and the other two flank it; on the stacked stage the dial
    // shrinks to leave room above it.
    const roomTop = pad + summaryHeight + 16;
    const roomBottom = stageHeight - (nav?.offsetHeight ?? 0) - 16;
    const scale = wide ? 1 : clamp((roomBottom - roomTop) / (size + geo.node + 10), CLOSE_SCALE_MIN, 1);
    const centreY = wide ? place.top + geo.radius : (roomTop + roomBottom) / 2;
    const centreX = place.left + geo.radius;
    geo.centreX = trackRect.left + centreX;

    if (wide && summary) {
      const lineHeight = intro.querySelector('.home-flow__main')?.offsetHeight ?? 0;
      const heading = summary.querySelector('.home-flow__summary-title');
      const middle = summary.querySelectorAll('.home-flow__notes > p')[1];
      const headingHeight = heading ? heading.offsetHeight + NOTE_GAP : 0;
      const rise = (SUMMARY_GAP + headingHeight + (middle?.offsetHeight ?? 0)) / 2;
      const headingTop = centreY + lineHeight / 2 - rise + SUMMARY_GAP;
      const noteTop = headingTop + headingHeight;
      // The side notes start where the ring is this wide at their top edge.
      const reach = Math.sqrt(Math.max(0, geo.radius ** 2 - (noteTop - centreY) ** 2)) + NOTE_CLEARANCE;
      const side = Math.max(NOTE_MIN, Math.min(NOTE_MAX, centreX - reach - NOTE_MARGIN));

      stage.style.setProperty('--flow-closing-rise', `${rise.toFixed(1)}px`);
      stage.style.setProperty('--flow-heading-top', `${headingTop.toFixed(1)}px`);
      stage.style.setProperty('--flow-note-top', `${noteTop.toFixed(1)}px`);
      stage.style.setProperty('--flow-note-reach', `${reach.toFixed(1)}px`);
      stage.style.setProperty('--flow-note-side', `${side.toFixed(1)}px`);
    }
    root.style.setProperty('--flow-guest', `${guest ? guest.offsetHeight : 0}px`);

    stage.style.setProperty('--flow-close-scale', scale.toFixed(4));
    stage.style.setProperty('--flow-close-lift', `${(centreY - place.top - geo.radius).toFixed(1)}px`);

    // The gate is two leaves meeting on the vertical line through the dial centre; each has to cover
    // its half of the viewport and travel far enough to clear it.
    const spanX = Math.max(centreX, stageWidth - centreX);
    const spanY = Math.max(centreY, Math.max(geo.viewHeight, stageHeight) + 140 - centreY);
    geo.cover = (spanX + 12) / scale;
    geo.leafScale = (Math.max(spanX, spanY) + 60) / scale / LEAF_SIZE;
    geo.toneGap = (centreX - TONE_INSET) / scale;
    rendered = NaN;
    opened = -1;
  };

  const settle = (delta) => {
    if (t === target && lagA === target && lagB === target) return;

    const amount = 1 - Math.exp((-(isScrubbing ? GEAR_RATE : SETTLE_RATE) * delta) / 1000);
    lagA += (target - lagA) * amount;
    lagB += (lagA - lagB) * amount;
    t += (lagB - t) * amount;
    if (Math.abs(target - t) < SETTLED && Math.abs(target - lagA) < SETTLED) {
      t = target;
      lagA = target;
      lagB = target;
    }
  };

  // The page stays free; picking a step scrolls to the place in the run where the dial rests on it.
  const goTo = (index) => {
    const position = geo.pinTop + geo.step * (index + 1.5);
    scrollToPosition(Math.round(position), { duration: PICK_TIME });
  };

  // The backdrop carries the change of ground behind every section on screen; the section's own sky
  // takes over once the change is done, and the backdrop is put away while the section's top edge is out of sight.
  const turnGround = (toSky, time) => {
    isSky = toSky;
    turnedAt = time;
    needsSync = true;

    setTone();
    stage.classList.toggle('is-sky', toSky);

    if (isSkyShown) {
      // The backdrop stands in for the sky at full strength before it fades.
      backdrop.classList.add('is-still', 'is-on');
      backdrop.classList.remove('is-parked');
      void backdrop.offsetWidth;
      backdrop.classList.remove('is-still');
    }
    isSkyShown = false;
    isParked = false;
    write(sky, 'opacity', '0');
    backdrop.classList.toggle('is-on', toSky);
  };

  const seatGround = (toSky) => {
    isSky = toSky;
    isInkLight = toSky;
    isSkyShown = toSky;
    isParked = false;
    turnedAt = -Infinity;
    needsSync = true;

    setTone();
    stage.classList.add('is-still');
    stage.classList.toggle('is-sky', toSky);
    backdrop.classList.add('is-still');
    backdrop.classList.remove('is-parked');
    backdrop.classList.toggle('is-on', toSky);
    write(sky, 'opacity', toSky ? '1' : '0');
    void stage.offsetWidth;
    stage.classList.remove('is-still');
    backdrop.classList.toggle('is-still', isDropped);
  };

  const updateGround = (state, ringY) => {
    const centre = ringY + geo.radius;
    const past = state.scroll - geo.pinTop;
    const isDeep = past > geo.run * FINISH_AFTER;
    let wantsSky = isSky;
    if (!ringLink.hasPilot) wantsSky = isSky ? centre <= geo.viewHeight + GROUND_SLACK : centre < geo.viewHeight - GROUND_SLACK;
    else if (ringLink.isLanded !== null) wantsSky = ringLink.isLanded;

    // A change that starts deep in the run comes from a jump of the page and is made outright.
    if (wantsSky !== isSky) {
      if (isDeep) seatGround(wantsSky);
      else turnGround(wantsSky, state.time);
    }

    const since = state.time - turnedAt;
    const inkLight = isSky && since >= INK_AT + INK_TIME;
    if (inkLight !== isInkLight) {
      isInkLight = inkLight;
      needsSync = true;
    }

    // Deep in the run nothing above the section can be seen, so an unfinished change is completed too.
    const skyShown = isSky && (since >= TURN_TIME || isDeep);
    if (skyShown !== isSkyShown) {
      isSkyShown = skyShown;
      write(sky, 'opacity', skyShown ? '1' : '0');
    }

    const parked = isSkyShown && past > geo.viewHeight * PARK_AFTER;
    if (parked !== isParked) {
      isParked = parked;
      backdrop.classList.toggle('is-parked', parked);
    }

    // Well above the section a fade still running is cut, so it cannot tint whatever is on screen there.
    const dropped = !isSky && past < -geo.viewHeight * DROP_BEFORE;
    if (dropped !== isDropped) {
      isDropped = dropped;
      backdrop.classList.toggle('is-still', dropped);
    }
  };

  // The ground reads as sky until the left door has cleared the edge of the viewport.
  const setTone = () => {
    if (isSky && gate < geo.toneGap) root.dataset.railTone = 'dark';
    else root.removeAttribute('data-rail-tone');
  };

  // A link to the revealed section lands where it has just come to rest behind the open gate. Its own
  // position cannot be used for that: unstuck, it lies one opening higher.
  let hasLanded = false;
  const landOnGuest = () => {
    if (hasLanded || !guest?.id || window.location.hash !== `#${guest.id}`) return;
    hasLanded = true;
    scrollToPosition(geo.pinTop + geo.run + geo.open, { immediate: true, force: true });
  };
  const onHashChange = () => {
    hasLanded = false;
    landOnGuest();
  };
  window.addEventListener('hashchange', onHashChange, { signal });

  // Past the closing state the scroll opens the stage like a gate: after the unlocking turn the two
  // halves slide apart from the centre line, each taking its half of the ring and its two nodes along.
  const updateOpening = (state) => {
    const past = state.scroll - geo.pinTop;
    const sealed = past < geo.run - geo.step * SEAL_BEFORE;
    const amount = clamp((past - geo.run) / Math.max(1, geo.open - geo.dwell));

    if (sealed !== isSealed) {
      isSealed = sealed;
      root.classList.toggle('is-sealed', sealed);
    }
    if (amount === opened) return;

    if (amount > 0 !== opened > 0) {
      stage.classList.toggle('is-opening', amount > 0);
      needsSync = true;
    }
    if (amount >= 1 !== opened >= 1) stage.classList.toggle('is-open', amount >= 1);
    opened = amount;

    const unlock = smooth(clamp(amount / OPEN_UNLOCK));
    const part = clamp((amount - OPEN_UNLOCK) / (1 - OPEN_UNLOCK));

    gate = geo.cover * Math.pow(part, OPEN_CURVE);
    twist = OPEN_TWIST * unlock;
    setTone();

    // Closed, the leaves overlap by a pixel so that nothing shows through the seam.
    [-1, 1].forEach((side, index) => {
      const shift = (side * gate).toFixed(1);
      const lap = (side * (gate - 0.5)).toFixed(1);
      write(leaves[index], 'transform', `translate3d(${lap}px, 0, 0) scale(${geo.leafScale.toFixed(3)})`);
      write(edges[index], 'transform', `translate3d(${shift}px, 0, 0) scaleY(${(unlock * geo.leafScale).toFixed(3)})`);
      write(arcs[index], 'transform', `translate3d(${shift}px, 0, 0)`);
    });
    rendered = NaN;
  };

  const arrive = (time, ringY, size) => {
    isAway = false;
    windSign = ringY + size / 2 < geo.viewHeight / 2 ? -1 : 1;
    windFrom = time;
    if (isEntered) return;

    // Nodes pop in the order the rim reaches them, starting from the edge that enters first.
    nodes.forEach((node, index) => {
      const slot = wrap(index - (Math.round(target) - 1), STEP_COUNT);
      const order = ENTER_ORDER[windSign < 0 ? wrap(slot + 2, STEP_COUNT) : slot];
      node.style.setProperty('--enter', String(order));
    });
    if (windSign < 0) write(rim, 'transform', 'scaleY(-1)');

    isEntered = true;
    drawAt = time + DRAW_TIME;
    stage.classList.add('is-entered');
    needsSync = true;
  };

  const updateEntry = (state, ringY, size) => {
    if (drawAt && state.time > drawAt) {
      drawAt = 0;
      stage.classList.add('is-drawn');
    }

    const haloTop = ringY - size * HALO_ABOVE;
    const haloBottom = ringY + size * (1 + HALO_BELOW);
    const isInSight = haloTop < geo.viewHeight - ARRIVE_INSET && haloBottom > ARRIVE_INSET;

    if (isAway && isInSight) arrive(state.time, ringY, size);
    else if (!isAway && (haloTop > geo.viewHeight || haloBottom < 0)) isAway = true;
  };

  const updateWind = (time) => {
    if (!windFrom) return;

    const left = 1 - (time - windFrom) / WIND_TIME;
    if (left <= 0) {
      wind = 0;
      windFrom = 0;
      return;
    }
    wind = windSign * WIND_ANGLE * left * left * left;
  };

  // The dial follows the scroll position while the page moves and rests on the nearest whole step when it stops.
  const updateGear = (state) => {
    const isBrisk = (Math.abs(state.velocity) / state.delta) * 1000 >= REST_SPEED;

    rest = isBrisk ? 0 : rest + state.delta;
    gear = clamp((state.scroll - geo.pinTop) / geo.step - 0.5, 0, CLOSED);
    isScrubbing = rest < REST_TIME;
    target = isScrubbing ? detent(gear) : Math.round(gear);

    if (!needsSeat) return;
    needsSeat = false;
    target = Math.round(gear);
    t = target;
    lagA = target;
    lagB = target;
  };

  const sync = () => {
    // While the page moves the centre follows the dial itself and swaps at the half-way points.
    let next = target;
    if (isScrubbing) next = shown < 0 || Math.abs(t - shown) > 0.5 + SWITCH_SLACK ? clamp(Math.round(t), 0, CLOSED) : shown;
    if (next === shown && !needsSync) return;
    shown = next;
    needsSync = false;

    const isClosed = shown === CLOSED;
    const isTitle = shown === 0 || isClosed;
    const isParting = opened > 0;
    // The closing line sits in the dial: the title on the wide stage, its own line on the stacked one.
    const closes = isEntered && isInkLight && isClosed && !isParting;
    current = isTitle ? -1 : shown - 1;

    stage.dataset.flowState = String(shown);
    stage.classList.toggle('is-closed', isClosed);

    if (isParting) intro.dataset.flowPos = 'above';
    else intro.dataset.flowPos = isEntered && (shown === 0 || (wide && closes)) ? 'on' : shown <= 2 ? 'above' : 'below';
    if (count) count.dataset.flowPos = !isEntered || !isInkLight || shown < 1 ? 'below' : isClosed ? 'above' : 'on';
    if (closing) closing.dataset.flowPos = closes ? 'on' : shown <= 2 || isParting ? 'above' : 'below';

    steps.forEach((step, index) => {
      let position = 'below';
      if (isEntered) {
        if (isInkLight && index === current) position = 'on';
        else if (isClosed || index < current) position = 'above';
      }
      step.dataset.flowPos = position;
    });

    nodes.forEach((node, index) => {
      node.classList.toggle('is-active', index === current);
      node.classList.toggle('is-passed', !isClosed && index < current);
      node.classList.toggle('is-lit', isClosed);
    });

    picks.forEach((pick, index) => {
      if (index === current) pick.setAttribute('aria-current', 'step');
      else pick.removeAttribute('aria-current');
    });
    dots.forEach((dot, index) => {
      dot.classList.toggle('is-active', index === current);
      if (index === current) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute('aria-current');
    });

    if (!isClosed) ring.classList.remove('is-closing');
  };

  const renderDial = () => {
    const turn = (t - 1) * -90 + wind + twist;
    const fill = clamp(t - 1, 0, STEP_COUNT);
    const lean = radians(turn);
    const counter = `rotate(${(-turn).toFixed(3)}deg)`;

    write(dial, 'transform', `rotate(${turn.toFixed(3)}deg)`);
    turns.forEach((turnElement, index) => {
      // A node leaves with the door it stands on; the shift is given in the turned frame of the dial.
      const shift = Math.sin(lean + radians(index * 90)) < 0 ? -gate : gate;
      const x = shift * Math.cos(lean);
      const y = -shift * Math.sin(lean);
      write(turnElement, 'transform', gate ? `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) ${counter}` : counter);
    });
    write(progress, 'strokeDashoffset', (STEP_COUNT - fill).toFixed(4));
    write(progress, 'opacity', isEntered && t - 1 > 0.0005 ? '1' : '0');

    if (digits) {
      const row = clamp(t, 1, STEP_COUNT) - 1;
      write(digits, 'transform', `translate3d(0, ${(row * -25).toFixed(3)}%, 0)`);
    }

    if (geo.labelHeight > 0) {
      const reach = geo.node / 2 + LABEL_GAP;
      labels.forEach((label, index) => {
        const position = wrap(turn + index * 90, 360) / 90;
        const quarter = Math.min(3, Math.floor(position));
        const angle = radians(mix(LABEL_ANGLES[quarter], LABEL_ANGLES[quarter + 1], smooth(position - quarter)));
        const x = Math.sin(angle) * (reach + geo.labelWidths[index] / 2);
        const y = -Math.cos(angle) * (reach + geo.labelHeight / 2);
        write(label, 'transform', `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`);
      });
    }
  };

  const renderAmbient = (state) => {
    const lift = (state.scroll - geo.top) / geo.viewHeight;

    if (isMoving !== rest < REST_TIME) {
      isMoving = !isMoving;
      stage.classList.toggle('is-moving', isMoving);
    }

    motes.forEach((mote, index) => {
      const config = MOTES[index % MOTES.length];
      const reach = geo.orbits[config.orbit] ?? geo.radius;
      const angle = config.angle + state.time * config.speed + lift * config.drift;
      const height = (1 - Math.cos(radians(angle))) / 2;
      const [inFrom, inTo, outFrom, outTo] = config.window;
      const alpha = clamp((height - inFrom) / (inTo - inFrom)) * (1 - clamp((height - outFrom) / (outTo - outFrom)));
      write(mote, 'transform', `rotate(${angle.toFixed(2)}deg) translate3d(0, ${(-reach).toFixed(1)}px, 0)`);
      write(mote, 'opacity', (alpha * 0.85).toFixed(3));
    });
  };

  const tick = (state) => {
    if (state.resized || needsMeasure) {
      if (state.resized && !fitsStage()) {
        restart();
        return;
      }
      needsMeasure = false;
      measure();
      landOnGuest();
    }

    const { scroll } = state;
    const size = geo.radius * 2;
    // The stage rides the track: it scrolls in, holds at the top for the run, then scrolls away.
    const ringY = geo.pinTop - scroll + clamp(scroll - geo.pinTop, 0, geo.run + geo.open) + geo.ringOffset;

    ringLink.x = geo.centreX;
    ringLink.y = ringY + geo.radius;
    ringLink.restY = geo.pinTop + geo.ringOffset + geo.radius;
    ringLink.radius = geo.radius;
    ringLink.dueAt = geo.pinTop - geo.viewHeight * LAND_BEFORE;
    ringLink.isSet = true;

    if (needsSeat) seatGround(ringLink.hasPilot ? scroll >= ringLink.dueAt : ringY + geo.radius < geo.viewHeight);
    updateGround(state, ringY);
    updateGear(state);
    updateOpening(state);

    if (scroll + geo.viewHeight * 2 < geo.top || scroll - geo.viewHeight > geo.bottom) return;

    updateEntry(state, ringY, size);
    updateWind(state.time);
    settle(state.delta);

    const complete = isEntered && target === CLOSED && t === target;
    if (complete !== isComplete) {
      isComplete = complete;
      if (complete) ring.classList.add('is-closing');
    }

    sync();
    if (t !== rendered || wind !== renderedWind) {
      rendered = t;
      renderedWind = wind;
      renderDial();
    }
    renderAmbient(state);
  };

  const observer = 'ResizeObserver' in window ? new ResizeObserver(() => { needsMeasure = true; }) : null;
  observer?.observe(root);
  observer?.observe(document.body);

  [picks, dots].forEach((buttons) => {
    buttons.forEach((button, index) => {
      button.addEventListener('click', () => goTo(index), { signal });
    });
  });
  steps.forEach((step, index) => {
    step.addEventListener('focusin', () => {
      if (index !== current) goTo(index);
    }, { signal });
  });
  picks.forEach((pick) => {
    pick.disabled = false;
    pick.removeAttribute('aria-hidden');
  });

  root.style.setProperty('--flow-turn', `${TURN_TIME}ms`);
  root.style.setProperty('--flow-ink-at', `${INK_AT}ms`);
  root.style.setProperty('--flow-ink-back', `${INK_BACK_AT}ms`);
  root.style.setProperty('--flow-ink-time', `${INK_TIME}ms`);
  backdrop.style.setProperty('--flow-turn', `${TURN_TIME}ms`);
  backdrop.classList.add('is-live');
  ringLink.isLive = true;

  const unsubscribe = onTick(tick);

  return () => {
    unsubscribe();
    controller.abort();
    observer?.disconnect();
    ringLink.isLive = false;
    ringLink.isSet = false;

    written.forEach((record, element) => {
      Object.keys(record).forEach((property) => {
        element.style[property] = '';
      });
    });
    ['--flow-turn', '--flow-ink-at', '--flow-ink-back', '--flow-ink-time'].forEach((name) => root.style.removeProperty(name));
    backdrop.style.removeProperty('--flow-turn');
    backdrop.classList.remove('is-live', 'is-on', 'is-still', 'is-parked');
    root.classList.remove('is-live', 'is-sealed');
    root.removeAttribute('data-rail-tone');
    stage.style.removeProperty('--flow-close-scale');
    stage.style.removeProperty('--flow-close-lift');
    ['--flow-closing-rise', '--flow-heading-top', '--flow-note-top', '--flow-note-reach', '--flow-note-side']
      .forEach((name) => stage.style.removeProperty(name));
    root.style.removeProperty('--flow-guest');
    CENTRE_VARS.forEach((name) => stage.style.removeProperty(name));
    stage.classList.remove('is-entered', 'is-drawn', 'is-moving', 'is-sky', 'is-still', 'is-closed', 'is-opening', 'is-open');
    stage.removeAttribute('data-flow-state');
    ring.classList.remove('is-closing');
    [intro, count, closing, ...steps].forEach((element) => element?.removeAttribute('data-flow-pos'));
    nodes.forEach((node) => {
      node.classList.remove('is-active', 'is-passed', 'is-lit');
      node.style.removeProperty('--enter');
    });
    picks.forEach((pick) => {
      pick.disabled = true;
      pick.setAttribute('aria-hidden', 'true');
      pick.removeAttribute('aria-current');
    });
    dots.forEach((dot) => {
      dot.classList.remove('is-active');
      dot.removeAttribute('aria-current');
    });
  };
}

function start(force = false) {
  if (isStarted && !force) return;
  isStarted = true;

  teardown?.();
  teardown = null;

  const root = document.querySelector('[data-flow]');
  if (root) teardown = setup(root);
}

document.addEventListener('astro:after-swap', () => {
  isStarted = false;
});
document.addEventListener('astro:page-load', () => start());
if (document.readyState !== 'loading') start();
