// Home services route: flight path, butterfly, station wake and scroll parallax. Past the end of the
// path the butterfly flies on into the flow dial below and lands in its centre.
import { ringLink } from './home-flow.js';
import { onTick } from './smooth-scroll.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const stackedLayout = window.matchMedia('(max-width: 959px)');
// Without vertical overflow the butterfly cannot cross the section edge, so it fades before it.
const canLeaveSection = Boolean(window.CSS?.supports?.('overflow', 'clip visible'));

const SAMPLE_GAP = 4;
const HEADING_OFFSET = 50;
const DEGREES = 180 / Math.PI;
const START_GAP = 72;
const TAPER_LENGTH = 300;
const TAPER_END = 30;
// Stacked layouts: how far across the screen the line sweeps between two services, as a share of the width,
// and the margin round each block of text inside which the line and the butterfly are out of sight.
const SWING_REACH = 0.86;
const TEXT_MARGIN = 16;
const PLAY_DELAY = 250;
const NEAR_RANGE = 1.1;
const PLAY_RANGE = 0.9;
const EXIT_REACH = canLeaveSection ? 110 : 0;
const FADE_FROM = canLeaveSection ? -30 : -170;
const FADE_TO = canLeaveSection ? 90 : -50;
// The butterfly has landed within this distance of the dial centre, and has left again beyond the other.
const LAND_SLACK = 24;
const LEAVE_SLACK = 46;
// The last leg keeps to the line of the path for this share of the drop, swings out by this many dial
// radii to the side and comes round into the centre from this far below it.
const LEG_LEAD = 0.12;
const LEG_SWING = 1.2;
const LEG_DIP = 0.9;
const LEG_STEPS = 32;

let teardown = null;
let restartTimer = 0;

const wrapDegrees = (value) => ((value % 360) + 360) % 360;
const settle = (delta, time) => 1 - Math.exp(-delta / time);

// Smooth S-curve through the points, leaving and entering each one vertically.
function curveThrough(points) {
  let d = `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const reach = (to.y - from.y) * 0.5;
    d += ` C${from.x.toFixed(1)} ${(from.y + reach).toFixed(1)} ${to.x.toFixed(1)} ${(to.y - reach).toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
  }

  return d;
}

function setup(section) {
  const svg = section.querySelector('[data-route-svg]');
  const basePath = section.querySelector('[data-route-base]');
  const litPath = section.querySelector('[data-route-lit]');
  const origin = section.querySelector('[data-route-origin]');
  const fades = Array.from(section.querySelectorAll('[data-route-fade]'));
  const lines = section.querySelector('[data-route-lines]');
  const maskField = section.querySelector('[data-route-mask-field]');
  const maskHoles = section.querySelector('[data-route-mask-holes]');
  const butterfly = section.querySelector('[data-route-butterfly]');
  const header = section.querySelector('[data-route-header]');
  if (!svg || !basePath || !litPath || !origin || !butterfly || !header) return null;

  const canAnimate = document.documentElement.classList.contains('has-motion') && !reduceMotion.matches;
  const canFlyOn = canAnimate && canLeaveSection;

  const stations = Array.from(section.querySelectorAll('[data-route-station]')).map((element) => ({
    element,
    side: element.dataset.side === 'left' ? -1 : 1,
    anchor: element.querySelector('[data-route-anchor]'),
    node: element.querySelector('[data-route-node]'),
    text: element.querySelector('[data-route-text]'),
    word: element.querySelector('[data-route-word]'),
    drift: element.querySelector('[data-route-drift]'),
    cluster: element.querySelector('[data-route-cluster]'),
    scene: element.querySelector('[data-scene]'),
    centerY: 0,
    nodeY: 0,
    playAt: 0,
    isAwake: element.classList.contains('is-awake'),
    isPassed: false,
    isPlaying: false,
    isNear: false,
  }));

  let top = 0;
  let left = 0;
  let width = 0;
  let height = 0;
  let total = 0;
  let gap = SAMPLE_GAP;
  let count = 0;
  let xs = new Float32Array(0);
  let ys = new Float32Array(0);
  let travel = 1;
  let isActive = false;
  let current = -1;
  let pointY = -1;
  let angle = 90 + HEADING_OFFSET;
  let heading = 1;
  let lastScroll = -1;
  let lastOffset = -1;
  let lastOpacity = null;
  let lastPose = '';
  let isPiloted = false;
  let isLanded = false;
  let isBehind = false;
  let covers = [];
  let swing = 1;
  let legLength = 0;
  let legFor = '';
  const legMarks = new Float32Array(LEG_STEPS + 1);
  const leg = { x: 0, y: 0, dx: 0, dy: 1 };

  // On stacked layouts the wave crosses the text; there it runs behind it, out of sight. Each service's text
  // is one cover, cut to the words and buttons it holds. The text moves while it is revealed, so the covers
  // are placed again once it has settled.
  const placeCovers = (isStacked) => {
    const rect = section.getBoundingClientRect();
    const range = document.createRange();
    covers = !isStacked ? [] : stations.map((station) => {
      const boxes = [];
      const walker = document.createTreeWalker(station.text, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim()) continue;
        range.selectNodeContents(node);
        boxes.push(...Array.from(range.getClientRects()));
      }
      station.text.querySelectorAll('.common-button, svg').forEach((element) => boxes.push(element.getBoundingClientRect()));
      const shown = boxes.filter((box) => box.width > 1 && box.height > 1);
      if (!shown.length) return null;
      return {
        left: Math.min(...shown.map((box) => box.left)) - rect.left - TEXT_MARGIN,
        right: Math.max(...shown.map((box) => box.right)) - rect.left + TEXT_MARGIN,
        top: Math.min(...shown.map((box) => box.top)) - rect.top - TEXT_MARGIN,
        bottom: Math.max(...shown.map((box) => box.bottom)) - rect.top + TEXT_MARGIN,
      };
    }).filter(Boolean);
    if (!lines || !maskField || !maskHoles) return;

    maskField.setAttribute('width', rect.width.toFixed(1));
    maskField.setAttribute('height', rect.height.toFixed(1));
    maskHoles.replaceChildren(...covers.map((cover) => {
      const hole = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      hole.setAttribute('x', cover.left.toFixed(1));
      hole.setAttribute('y', cover.top.toFixed(1));
      hole.setAttribute('width', (cover.right - cover.left).toFixed(1));
      hole.setAttribute('height', (cover.bottom - cover.top).toFixed(1));
      hole.setAttribute('rx', '24');
      return hole;
    }));
    if (covers.length) lines.setAttribute('mask', 'url(#home-route-mask)');
    else lines.removeAttribute('mask');
  };
  let needsCovers = false;
  const onSettle = (event) => {
    if (event.target instanceof Element && event.target.closest('[data-route-text]')) needsCovers = true;
  };
  section.addEventListener('transitionend', onSettle);
  section.addEventListener('animationend', onSettle);

  const measure = (viewHeight) => {
    const rect = section.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const isStacked = stackedLayout.matches;

    top = rect.top + window.scrollY;
    left = rect.left;
    width = rect.width;
    height = rect.height;
    travel = isStacked ? 0.4 : 1;

    const start = { x: width / 2, y: headerRect.bottom - rect.top + START_GAP };
    const points = [start];
    let previous = null;

    stations.forEach((station, index) => {
      const nodeRect = station.node.getBoundingClientRect();
      const node = { x: nodeRect.left - rect.left, y: nodeRect.top - rect.top };

      station.centerY = station.anchor.getBoundingClientRect().top - rect.top;
      station.nodeY = node.y;

      // Stacked layouts: the line swoops in beside the first cluster, and between two services it sweeps
      // across the screen and back like a wave, passing behind the text and pictures on the way.
      if (isStacked) {
        const from = previous ?? start;
        points.push({ x: width * SWING_REACH, y: (from.y + node.y) / 2 });
      }

      points.push(node);
      previous = node;
    });

    // The last leg carries on to the side the path was making for when it ended.
    swing = points[points.length - 1].x <= width / 2 ? 1 : -1;
    points.push({ x: width / 2, y: height });
    legFor = '';

    placeCovers(isStacked);

    const d = curveThrough(points);
    svg.setAttribute('viewBox', `0 0 ${width.toFixed(1)} ${height.toFixed(1)}`);
    basePath.setAttribute('d', d);
    litPath.setAttribute('d', d);
    origin.setAttribute('cx', start.x.toFixed(1));
    origin.setAttribute('cy', start.y.toFixed(1));
    fades.forEach((fade) => {
      fade.setAttribute('y1', (height - TAPER_END - TAPER_LENGTH).toFixed(1));
      fade.setAttribute('y2', (height - TAPER_END).toFixed(1));
    });

    total = litPath.getTotalLength();
    count = Math.max(2, Math.ceil(total / SAMPLE_GAP) + 1);
    gap = total / (count - 1);
    xs = new Float32Array(count);
    ys = new Float32Array(count);
    for (let index = 0; index < count; index += 1) {
      const point = litPath.getPointAtLength(index * gap);
      xs[index] = point.x;
      ys[index] = point.y;
    }

    litPath.style.strokeDasharray = `${total.toFixed(1)} ${total.toFixed(1)}`;
    litPath.style.strokeDashoffset = canAnimate ? total.toFixed(1) : '0';
    current = pointY < 0 ? -1 : lengthAt(pointY);
    lastScroll = -1;
    lastOffset = -1;
  };

  // The path only ever runs downwards, so its length at a given height is a binary search.
  function lengthAt(y) {
    if (y <= ys[0]) return 0;
    if (y >= ys[count - 1]) return total;

    let low = 0;
    let high = count - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (ys[middle] <= y) low = middle;
      else high = middle;
    }

    const span = ys[high] - ys[low];
    return (low + (span > 0 ? (y - ys[low]) / span : 0)) * gap;
  }

  const setNear = (station, isNear) => {
    if (station.isNear === isNear) return;
    station.isNear = isNear;
    station.element.classList.toggle('is-near', isNear);
  };

  const setPlaying = (station, isPlaying) => {
    if (station.isPlaying === isPlaying) return;
    station.isPlaying = isPlaying;
    station.scene?.classList.toggle('is-playing', isPlaying);
  };

  // The last leg, from the end of the path to the dial centre: a curve that leaves along the path, swings
  // out to one side and curls into the centre.
  const placeOnLeg = (t, toX, toY) => {
    const fromX = xs[count - 1];
    const fromY = ys[count - 1];
    const leadY = fromY + (toY - fromY) * LEG_LEAD;
    const sideX = toX + swing * ringLink.radius * LEG_SWING;
    const sideY = toY + ringLink.radius * LEG_DIP;
    const u = 1 - t;

    leg.x = u * u * u * fromX + 3 * u * u * t * fromX + 3 * u * t * t * sideX + t * t * t * toX;
    leg.y = u * u * u * fromY + 3 * u * u * t * leadY + 3 * u * t * t * sideY + t * t * t * toY;
    leg.dx = 6 * u * t * (sideX - fromX) + 3 * t * t * (toX - sideX);
    leg.dy = 3 * u * u * (leadY - fromY) + 6 * u * t * (sideY - leadY) + 3 * t * t * (toY - sideY);
  };

  // Length of the leg to the resting dial, with marks along it so that the butterfly keeps an even pace.
  const measureLeg = (toX, toY) => {
    let fromX = xs[count - 1];
    let fromY = ys[count - 1];

    legMarks[0] = 0;
    for (let step = 1; step <= LEG_STEPS; step += 1) {
      placeOnLeg(step / LEG_STEPS, toX, toY);
      legMarks[step] = legMarks[step - 1] + Math.hypot(leg.x - fromX, leg.y - fromY);
      fromX = leg.x;
      fromY = leg.y;
    }
    legLength = legMarks[LEG_STEPS];
  };

  const legTime = (distance) => {
    if (distance <= 0) return 0;
    if (distance >= legLength) return 1;

    let step = 1;
    while (legMarks[step] < distance) step += 1;
    const span = legMarks[step] - legMarks[step - 1];
    return (step - 1 + (span > 0 ? (distance - legMarks[step - 1]) / span : 0)) / LEG_STEPS;
  };

  const setLanded = (landed) => {
    ringLink.isLanded = landed;
    if (landed === isLanded) return;
    isLanded = landed;
    butterfly.classList.toggle('is-landed', landed);
  };

  const update = (state) => {
    if (state.resized || !count) measure(state.height);

    if (needsCovers) {
      needsCovers = false;
      placeCovers(stackedLayout.matches);
    }

    const viewTop = state.scroll - top;
    const isInRange = viewTop > -state.height * 2 && viewTop < height + state.height;
    if (isInRange !== isActive) {
      isActive = isInRange;
      section.classList.toggle('is-active', isInRange);
      current = -1;
      pointY = -1;
      if (!isInRange) {
        stations.forEach((station) => {
          setNear(station, false);
          setPlaying(station, false);
        });
      }
    }
    if (!isInRange || !canAnimate) {
      // Out of range below the section the butterfly is in the dial; above it, it has not set out.
      if (canFlyOn) setLanded(viewTop > height);
      return;
    }

    const hasScrolled = state.scroll !== lastScroll;
    lastScroll = state.scroll;

    const piloted = canFlyOn && ringLink.isLive && ringLink.isSet;
    if (piloted !== isPiloted) {
      isPiloted = piloted;
      current = -1;
    }

    // Past the end of the path the butterfly flies on to the centre of the flow dial and is due there
    // shortly before the dial is pinned; without a live dial it goes straight down and out of the section.
    const focusY = viewTop + state.height * 0.5;
    const lead = Math.max(0, focusY - height);
    const ringX = ringLink.x - left;
    if (piloted) {
      const key = `${ringX},${ringLink.restY - top},${ringLink.radius}`;
      if (key !== legFor) {
        legFor = key;
        measureLeg(ringX, ringLink.restY - top);
      }
    }
    const span = Math.max(1, ringLink.dueAt + state.height * 0.5 - top - height);
    const target = lengthAt(focusY) + (piloted ? legLength * Math.min(1, lead / span) : Math.min(EXIT_REACH, lead));

    if (current < 0 || Math.abs(target - current) < 0.05) current = target;
    else current += (target - current) * settle(state.delta, 190);

    if (target - current > 1) heading = 1;
    else if (current - target > 1) heading = -1;

    const beyond = Math.max(0, current - total);
    const position = (current - beyond) / gap;
    const index = Math.min(count - 2, Math.floor(position));
    const mix = position - index;
    const before = Math.max(0, index - 3);
    const after = Math.min(count - 1, index + 4);
    let x = xs[index] + (xs[index + 1] - xs[index]) * mix;
    let y = ys[index] + (ys[index + 1] - ys[index]) * mix;
    let aimX = xs[after] - xs[before];
    let aimY = ys[after] - ys[before];
    if (piloted && beyond > 0 && legLength > 0) {
      // The leg ends on the centre wherever the pinned dial has carried it by now.
      placeOnLeg(legTime(beyond), ringX, ringLink.y + viewTop);
      x = leg.x;
      y = leg.y;
      aimX = leg.dx;
      aimY = leg.dy;
    } else {
      y += beyond;
    }
    pointY = Math.min(y, height);

    const aim = Math.atan2(aimY * heading, aimX * heading) * DEGREES + HEADING_OFFSET;
    const turn = wrapDegrees(aim - angle + 180) - 180;
    angle += Math.abs(turn) < 0.05 ? turn : turn * settle(state.delta, 240);

    const pose = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${angle.toFixed(1)}deg)`;
    if (pose !== lastPose) {
      lastPose = pose;
      butterfly.style.transform = pose;
    }

    const offset = Math.round(Math.max(0, total - current) * 10) / 10;
    if (offset !== lastOffset) {
      lastOffset = offset;
      litPath.style.strokeDashoffset = String(offset);
    }

    const behind = covers.some((cover) => x > cover.left && x < cover.right && y > cover.top && y < cover.bottom);
    if (behind !== isBehind) {
      isBehind = behind;
      butterfly.classList.toggle('is-behind', behind);
    }

    // On its way to the dial the butterfly stays in full view until it lands; otherwise it fades at the end.
    const fade = (FADE_TO - (current - total)) / (FADE_TO - FADE_FROM);
    const opacity = piloted ? '' : String(Math.round(Math.min(1, Math.max(0, fade)) * 100) / 100);
    if (opacity !== lastOpacity) {
      lastOpacity = opacity;
      butterfly.style.opacity = opacity;
    }
    if (piloted) setLanded(beyond >= legLength - (isLanded ? LEAVE_SLACK : LAND_SLACK));
    else if (canFlyOn) setLanded(viewTop > height);

    stations.forEach((station) => {
      // A station wakes as soon as its picture comes up from the bottom of the screen, wherever the butterfly is.
      if (!station.isAwake && station.centerY - viewTop < state.height) {
        station.isAwake = true;
        station.playAt = state.time + PLAY_DELAY;
        station.element.classList.add('is-awake');
      }

      const isPassed = y >= station.nodeY - 2;
      if (isPassed !== station.isPassed) {
        station.isPassed = isPassed;
        station.element.classList.toggle('is-passed', isPassed);
      }

      const shift = focusY - station.centerY;
      const ratio = shift / state.height;
      const isNear = ratio > -NEAR_RANGE && ratio < NEAR_RANGE;
      const wasNear = station.isNear;
      setNear(station, isNear);
      if (!isNear) {
        setPlaying(station, false);
        return;
      }

      if (hasScrolled || !wasNear) {
        const slide = ratio * width * station.side * travel;
        station.word.style.transform = `translate3d(${(slide * -0.09).toFixed(1)}px, 0, 0)`;
        station.drift.style.transform = `translate3d(${(slide * 0.04).toFixed(1)}px, 0, 0)`;
        station.cluster.style.transform = `translate3d(0, ${(shift * 0.07 * travel).toFixed(1)}px, 0)`;
      }

      setPlaying(station, station.isAwake && state.time >= station.playAt && ratio > -PLAY_RANGE && ratio < PLAY_RANGE);
    });
  };

  section.classList.toggle('is-animated', canAnimate);
  ringLink.hasPilot = canFlyOn;
  const unsubscribe = onTick(update);

  return () => {
    unsubscribe();
    section.removeEventListener('transitionend', onSettle);
    section.removeEventListener('animationend', onSettle);
    ringLink.hasPilot = false;
    ringLink.isLanded = null;
    section.classList.remove('is-animated', 'is-active');
    butterfly.classList.remove('is-landed', 'is-behind');
    lines?.removeAttribute('mask');
    butterfly.style.transform = '';
    butterfly.style.opacity = '';
    litPath.style.strokeDashoffset = '0';
    stations.forEach((station) => {
      setNear(station, false);
      setPlaying(station, false);
      station.element.classList.remove('is-passed');
      station.word.style.transform = '';
      station.drift.style.transform = '';
      station.cluster.style.transform = '';
    });
  };
}

function init() {
  window.clearTimeout(restartTimer);
  teardown?.();
  teardown = null;

  const section = document.querySelector('[data-route]');
  if (section) teardown = setup(section);
}

document.addEventListener('astro:page-load', init);
reduceMotion.addEventListener('change', () => {
  window.clearTimeout(restartTimer);
  restartTimer = window.setTimeout(init, 0);
});
if (document.readyState !== 'loading') init();
