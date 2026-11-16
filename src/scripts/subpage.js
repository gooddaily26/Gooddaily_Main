// Sub page motion: hero parallax, drifting outline words, statement light-up and the process diagram.
import { onTick } from './smooth-scroll.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SVG_NS = 'http://www.w3.org/2000/svg';
// Share of the process progress spent drawing one ring; the links split the rest.
const RING_SHARE = 0.08;
// Dash length of one round dot.
const DOT = 0.01;
// Distance in px over which the marker fades at each end of a link.
const MARKER_FADE = 14;
// Distance in px the closing clouds rise while they scroll into view.
const CLOUD_RISE = 48;

let cleanups = [];

const clamp = (value) => Math.min(1, Math.max(0, value));
const pageTop = (element) => element.getBoundingClientRect().top + window.scrollY;

function initHero() {
  const hero = document.querySelector('[data-subpage-hero]');
  if (!hero) return;

  const word = hero.querySelector('[data-subpage-word]');
  const clouds = Array.from(hero.querySelectorAll('[data-subpage-cloud]')).map((element) => ({
    element,
    direction: element.dataset.subpageCloud === 'left' ? -1 : 1,
  }));
  let height = 0;
  let lastProgress = -1;

  cleanups.push(onTick((state) => {
    if (state.resized) {
      height = hero.offsetHeight;
      lastProgress = -1;
    }

    const progress = clamp(state.scroll / (height * 1.2));
    if (progress === lastProgress) return;
    lastProgress = progress;

    if (word) {
      word.style.transform = `translate3d(${(-progress * state.width * 0.26).toFixed(1)}px, 0, 0)`;
    }
    clouds.forEach(({ element, direction }) => {
      const shift = direction * progress * state.width * 0.12;
      element.style.transform = `translate3d(${shift.toFixed(1)}px, ${(-progress * height * 0.06).toFixed(1)}px, 0)`;
    });
  }));

  cleanups.push(() => {
    if (word) word.style.transform = '';
    clouds.forEach(({ element }) => {
      element.style.transform = '';
    });
  });
}

function initDrift() {
  const words = Array.from(document.querySelectorAll('[data-subpage-drift]')).map((element) => ({
    element,
    target: element.firstElementChild,
    top: 0,
    height: 0,
    last: -1,
  }));
  const clouds = Array.from(document.querySelectorAll('[data-subpage-rise]')).map((element) => ({
    element,
    top: 0,
    last: -1,
  }));
  if (!words.length && !clouds.length) return;

  cleanups.push(onTick((state) => {
    if (state.resized) {
      words.forEach((item) => {
        item.top = pageTop(item.element);
        item.height = item.element.offsetHeight;
        item.last = -1;
      });
      clouds.forEach((item) => {
        item.element.style.transform = '';
        item.top = pageTop(item.element);
        item.last = -1;
      });
    }

    words.forEach((item) => {
      const progress = clamp((state.scroll + state.height - item.top) / (state.height + item.height));
      if (progress === item.last) return;
      item.last = progress;
      item.target.style.transform = `translate3d(${((0.5 - progress) * state.width * 0.34).toFixed(1)}px, 0, 0)`;
    });

    clouds.forEach((item) => {
      const progress = clamp((state.scroll + state.height - item.top) / (state.height * 0.8));
      if (progress === item.last) return;
      item.last = progress;
      item.element.style.transform = `translate3d(0, ${((1 - progress) * CLOUD_RISE).toFixed(1)}px, 0)`;
    });
  }));

  cleanups.push(() => {
    words.forEach((item) => {
      item.target.style.transform = '';
    });
    clouds.forEach((item) => {
      item.element.style.transform = '';
    });
  });
}

function initStatements() {
  const blocks = Array.from(document.querySelectorAll('[data-subpage-statement]')).map((element) => {
    const text = element.textContent.replace(/\s+/g, ' ').trim();
    const parts = text.split(' ');
    element.textContent = '';
    const words = parts.map((part, index) => {
      const word = document.createElement('span');
      word.textContent = part;
      element.appendChild(word);
      if (index < parts.length - 1) element.appendChild(document.createTextNode(' '));
      return { element: word, last: -1 };
    });
    return { element, text, words, top: 0, height: 0 };
  });
  if (!blocks.length) return;

  cleanups.push(onTick((state) => {
    if (state.resized) {
      blocks.forEach((block) => {
        block.top = pageTop(block.element);
        block.height = block.element.offsetHeight;
      });
    }

    blocks.forEach((block) => {
      const start = block.top - state.height * 0.86;
      const end = block.top + block.height - state.height * 0.5;
      const lit = clamp((state.scroll - start) / Math.max(1, end - start)) * (block.words.length + 3);
      block.words.forEach((word, index) => {
        const level = Math.round(clamp((lit - index) / 3) * 20) / 20;
        if (level === word.last) return;
        word.last = level;
        word.element.style.opacity = String(0.3 + level * 0.7);
      });
    });
  }));

  cleanups.push(() => {
    blocks.forEach((block) => {
      block.element.textContent = block.text;
    });
  });
}

function createShape(svg, tag, className) {
  const shape = document.createElementNS(SVG_NS, tag);
  shape.setAttribute('class', className);
  svg.appendChild(shape);
  return shape;
}

// Process diagram: a ring around every disc and a straight link between neighbouring rings.
// All geometry comes from the measured disc centres, so each link starts and ends on the ring edge.
function initProcess(canAnimate) {
  const stage = document.querySelector('[data-subpage-process]');
  if (!stage) return;

  const svg = stage.querySelector('[data-process-svg]');
  const marker = stage.querySelector('[data-process-marker]');
  const steps = Array.from(stage.querySelectorAll('[data-process-step]'));
  const discs = steps.map((step) => step.querySelector('[data-process-disc]'));
  if (!svg || discs.length < 2 || discs.some((disc) => !disc)) return;

  svg.textContent = '';
  const rings = discs.map(() => ({
    base: createShape(svg, 'circle', 'service-steps__ring service-steps__ring--base'),
    lit: createShape(svg, 'circle', 'service-steps__ring service-steps__ring--lit'),
  }));
  const links = discs.slice(1).map(() => ({
    base: createShape(svg, 'line', 'service-steps__line service-steps__line--base'),
    lit: createShape(svg, 'line', 'service-steps__line service-steps__line--lit'),
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    length: 0,
  }));
  rings.forEach((ring) => ring.lit.setAttribute('pathLength', '1'));

  const linkShare = (1 - RING_SHARE * rings.length) / links.length;
  let start = 0;
  let end = 1;
  let current = -1;
  let lastDrawn = -1;
  let activeCount = -1;

  const measure = (state) => {
    const style = window.getComputedStyle(stage);
    const ringGap = parseFloat(style.getPropertyValue('--step-ring-gap')) || 10;
    const lineGap = parseFloat(style.getPropertyValue('--step-line-gap')) || 6;
    const stroke = parseFloat(style.getPropertyValue('--step-stroke')) || 2.5;
    const dot = parseFloat(style.getPropertyValue('--step-dot')) || 10;

    const frame = stage.getBoundingClientRect();
    const nodes = discs.map((disc) => {
      const box = disc.getBoundingClientRect();
      return {
        x: box.left - frame.left + box.width / 2,
        y: box.top - frame.top + box.height / 2,
        ring: box.width / 2 + ringGap,
      };
    });

    svg.setAttribute('viewBox', `0 0 ${frame.width} ${frame.height}`);

    rings.forEach((ring, index) => {
      const node = nodes[index];
      const facing = nodes[index === 0 ? 1 : index - 1];
      const turn = index === 0 ? 180 : 0;
      const angle = (Math.atan2(facing.y - node.y, facing.x - node.x) * 180) / Math.PI + turn;
      const circumference = 2 * Math.PI * node.ring;
      const period = circumference / Math.max(1, Math.round(circumference / dot));

      [ring.base, ring.lit].forEach((circle) => {
        circle.setAttribute('cx', node.x.toFixed(2));
        circle.setAttribute('cy', node.y.toFixed(2));
        circle.setAttribute('r', node.ring.toFixed(2));
        circle.setAttribute('transform', `rotate(${angle.toFixed(2)} ${node.x.toFixed(2)} ${node.y.toFixed(2)})`);
      });
      ring.base.style.strokeDasharray = `${DOT} ${(period - DOT).toFixed(3)}`;
      ring.lit.style.strokeDasharray = '1 2';
    });

    links.forEach((link, index) => {
      const from = nodes[index];
      const to = nodes[index + 1];
      const distance = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const ux = (to.x - from.x) / distance;
      const uy = (to.y - from.y) / distance;
      const trimFrom = from.ring + stroke + lineGap;
      const trimTo = to.ring + stroke + lineGap;
      const length = Math.max(0, distance - trimFrom - trimTo);
      const period = (length - 0.02) / Math.max(1, Math.round(length / dot));

      link.x = from.x + ux * trimFrom;
      link.y = from.y + uy * trimFrom;
      link.dx = ux * length;
      link.dy = uy * length;
      link.length = length;

      const dots = `${DOT} ${(Math.max(1, period) - DOT).toFixed(3)}`;

      [link.base, link.lit].forEach((line) => {
        line.setAttribute('x1', link.x.toFixed(2));
        line.setAttribute('y1', link.y.toFixed(2));
        line.style.strokeDasharray = dots;
      });
      link.base.setAttribute('x2', (link.x + link.dx).toFixed(2));
      link.base.setAttribute('y2', (link.y + link.dy).toFixed(2));
    });

    const top = frame.top + window.scrollY;
    start = top + nodes[0].y - state.height * 0.86;
    end = Math.max(start + state.height * 0.4, top + nodes[nodes.length - 1].y - state.height * 0.5);
    lastDrawn = -1;
  };

  const draw = (progress) => {
    let count = 0;
    let markerX = 0;
    let markerY = 0;
    let markerOpacity = 0;

    rings.forEach((ring, index) => {
      const ringStart = index * (RING_SHARE + linkShare);
      const ringProgress = clamp((progress - ringStart) / RING_SHARE);
      ring.lit.style.strokeDashoffset = (1 - ringProgress).toFixed(4);
      if (progress > ringStart || progress >= 1) count += 1;

      const link = links[index];
      if (!link) return;
      // The lit link grows from its start, so its dots come on one by one over the dim ones
      const linkProgress = clamp((progress - ringStart - RING_SHARE) / linkShare);
      link.lit.setAttribute('x2', (link.x + link.dx * linkProgress).toFixed(2));
      link.lit.setAttribute('y2', (link.y + link.dy * linkProgress).toFixed(2));
      link.lit.style.visibility = linkProgress > 0 ? 'visible' : 'hidden';
      if (linkProgress > 0 && linkProgress < 1) {
        const travelled = link.length * linkProgress;
        markerX = link.x + link.dx * linkProgress;
        markerY = link.y + link.dy * linkProgress;
        markerOpacity = clamp(Math.min(travelled, link.length - travelled) / MARKER_FADE);
      }
    });

    if (marker && canAnimate) {
      marker.style.opacity = markerOpacity.toFixed(3);
      if (markerOpacity > 0) marker.style.transform = `translate3d(${markerX.toFixed(1)}px, ${markerY.toFixed(1)}px, 0)`;
    }

    if (count !== activeCount) {
      activeCount = count;
      steps.forEach((step, index) => step.classList.toggle('is-on', index < count));
    }
  };

  stage.classList.toggle('is-animated', canAnimate);

  cleanups.push(onTick((state) => {
    if (state.resized) measure(state);

    const target = canAnimate ? clamp((state.scroll - start) / (end - start)) : 1;
    if (current < 0 || !canAnimate) current = target;
    else current += (target - current) * Math.min(1, state.delta * 0.008);
    if (Math.abs(target - current) < 0.0005) current = target;

    if (current === lastDrawn) return;
    lastDrawn = current;
    draw(current);
  }));

  cleanups.push(() => {
    stage.classList.remove('is-animated');
    steps.forEach((step) => step.classList.remove('is-on'));
    svg.textContent = '';
    if (marker) {
      marker.style.transform = '';
      marker.style.opacity = '';
    }
  });
}

function init() {
  cleanups.forEach((cleanup) => cleanup());
  cleanups = [];

  if (!document.querySelector('.subpage')) return;

  const canAnimate = !reduceMotion.matches;
  initProcess(canAnimate);
  if (!canAnimate) return;

  initHero();
  initDrift();
  initStatements();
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
reduceMotion.addEventListener('change', init);
if (document.readyState !== 'loading') initOnce();
