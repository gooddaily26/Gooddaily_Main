// Page motion: title and block reveals, hero intro, pointer trail and butterflies, brand row, quick menu, ambient scenes and their tilt.
import { onTick } from './smooth-scroll.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const TRAIL_LIFE = 850;
const TRAIL_LIMIT = 360;
// Pointer positions closer than TRAIL_STEP px are skipped; the curve is sampled every TRAIL_GRAIN px
// and its fade is laid down in TRAIL_BANDS overlapping strokes.
const TRAIL_STEP = 6;
const TRAIL_GRAIN = 3;
const TRAIL_BANDS = 26;
// Held trail: colour of the line when new and when old, and the width of the colouring pass.
const TRAIL_FRESH = [31, 98, 224];
const TRAIL_AGED = [60, 192, 238];
const TRAIL_TINT_WIDTH = 12;
const CHASE_NEAR = 110;
const CHASE_FAR = 210;
const CHASE_FOLLOW = 3;
const CHASE_RETURN = 2.2;

let cleanups = [];

const clamp = (value) => Math.min(1, Math.max(0, value));

function observe(targets, options, onChange) {
  if (!targets.length || !('IntersectionObserver' in window)) return undefined;
  const observer = new IntersectionObserver((entries) => entries.forEach(onChange), options);
  targets.forEach((target) => observer.observe(target));
  cleanups.push(() => observer.disconnect());
  return observer;
}

function splitTitle(element) {
  if (element.dataset.split === 'true') return;

  const heading = element.closest('h1, h2, h3') ?? element;
  if (!heading.hasAttribute('aria-label')) {
    heading.setAttribute('aria-label', heading.textContent.replace(/\s+/g, ' ').trim());
  }

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  textNodes.forEach((node) => {
    const fragment = document.createDocumentFragment();
    node.textContent.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) {
        fragment.appendChild(document.createTextNode(' '));
        return;
      }
      const word = document.createElement('span');
      word.className = 'title-word';
      word.setAttribute('aria-hidden', 'true');
      word.textContent = part;
      fragment.appendChild(word);
    });
    node.parentNode.replaceChild(fragment, node);
  });

  element.dataset.split = 'true';
}

// Reveals words line by line. Each line sits in a clipping pair that slides open with
// transforms only, so the wipe keeps running smoothly while the main thread is busy.
function playWipe(root, words, { delay = 0, duration = 1000, overlap = 0.62, onDone } = {}) {
  const finish = () => {
    words.forEach((word) => word.classList.add('is-shown'));
    onDone?.();
  };
  if (!words.length) {
    finish();
    return;
  }

  const topLevel = (node) => {
    let current = node;
    while (current.parentNode !== root) current = current.parentNode;
    return current;
  };

  const segments = [];
  words.forEach((word) => {
    const rect = word.getBoundingClientRect();
    const middle = rect.top + rect.height / 2;
    const last = segments[segments.length - 1];
    const sameLine = last && Math.abs(last.middle - middle) < rect.height / 2;
    if (last && sameLine) {
      last.last = topLevel(word);
      last.right = rect.right;
      return;
    }
    segments.push({
      first: topLevel(word),
      last: topLevel(word),
      middle,
      left: rect.left,
      right: rect.right,
      newLine: Boolean(last) && !sameLine,
    });
  });

  const hasOverlap = segments.some((segment, index) => index > 0 && segments[index - 1].last === segment.first);
  if (hasOverlap) {
    finish();
    return;
  }

  const widest = Math.max(...segments.map((segment) => segment.right - segment.left));
  const added = [];
  let previousStart = delay;
  let previousEnd = delay;

  segments.forEach((segment, index) => {
    const span = duration * Math.min(1, Math.max(0.45, (segment.right - segment.left) / widest));
    let begin = delay;
    if (index > 0) begin = previousStart + (previousEnd - previousStart) * overlap;
    previousStart = begin;
    previousEnd = begin + span;

    const outer = document.createElement('span');
    const inner = document.createElement('span');
    outer.className = 'common-wipe';
    inner.className = 'common-wipe__inner';
    outer.style.setProperty('--wipe-delay', `${Math.round(begin)}ms`);
    outer.style.setProperty('--wipe-duration', `${Math.round(span)}ms`);
    outer.appendChild(inner);

    const nodes = [];
    for (let node = segment.first; node; node = node.nextSibling) {
      nodes.push(node);
      if (node === segment.last) break;
    }
    root.insertBefore(outer, segment.first);
    nodes.forEach((node) => inner.appendChild(node));

    if (segment.newLine) {
      let hasBreak = false;
      for (let node = outer.previousSibling; node && !node.classList?.contains('common-wipe'); node = node.previousSibling) {
        if (node.nodeName === 'BR') hasBreak = true;
      }
      if (!hasBreak) {
        const lineBreak = document.createElement('br');
        root.insertBefore(lineBreak, outer);
        added.push(lineBreak);
      }
    }
    added.push(outer);
  });

  root.classList.add('is-wiping');
  words.forEach((word) => word.classList.add('is-shown'));

  let isRestored = false;
  const restore = () => {
    if (isRestored) return;
    isRestored = true;
    added.forEach((node) => {
      const inner = node.firstElementChild;
      if (inner) while (inner.firstChild) root.insertBefore(inner.firstChild, node);
      node.remove();
    });
    root.classList.remove('is-wiping');
  };

  const timer = window.setTimeout(() => {
    restore();
    onDone?.();
  }, previousEnd + 80);
  cleanups.push(() => {
    window.clearTimeout(timer);
    restore();
  });
}

function initReveal(canAnimate) {
  const targets = Array.from(document.querySelectorAll('[data-reveal], [data-reveal-group]'));
  const isTitle = (target) => target.dataset.reveal === 'title' || target.dataset.reveal === 'lines';

  targets.forEach((target) => {
    if (target.dataset.revealDelay) {
      target.style.setProperty('--reveal-delay', `${target.dataset.revealDelay}s`);
    }
    if (target.hasAttribute('data-reveal-group')) {
      Array.from(target.children).forEach((child, index) => {
        child.style.setProperty('--reveal-delay', `${(index * 0.08).toFixed(2)}s`);
      });
    }
  });

  if (!canAnimate || !('IntersectionObserver' in window)) {
    targets.forEach((target) => target.classList.add('is-revealed'));
    return;
  }

  targets.filter(isTitle).forEach(splitTitle);

  const observer = observe(targets, { rootMargin: '0px 0px -18% 0px' }, (entry) => {
    if (!entry.isIntersecting) return;
    const target = entry.target;
    target.classList.add('is-revealed');
    observer.unobserve(target);
    if (!isTitle(target)) return;
    playWipe(target, Array.from(target.querySelectorAll('.title-word')), {
      delay: (Number(target.dataset.revealDelay) || 0) * 1000,
    });
  });

  let isDone = false;
  cleanups.push(onTick((state) => {
    if (isDone || state.scroll + state.height < document.documentElement.scrollHeight - 2) return;
    targets.forEach((target) => target.classList.add('is-revealed'));
    isDone = true;
  }));
}

function initHero(canAnimate) {
  const hero = document.querySelector('[data-hero]');
  if (!hero) return;

  // Nothing in the hero is meant to be dragged; holding the button there colours the pointer trail instead.
  const onDragStart = (event) => event.preventDefault();
  hero.addEventListener('dragstart', onDragStart);
  cleanups.push(() => hero.removeEventListener('dragstart', onDragStart));

  if (!canAnimate) {
    hero.classList.add('is-ready', 'is-intro-done');
    return;
  }

  const clouds = Array.from(hero.querySelectorAll('.home-hero__intro img'));
  let doneTimer = 0;
  const start = () => {
    if (hero.classList.contains('is-ready')) return;
    hero.classList.add('is-ready');
    const display = hero.querySelector('.home-hero__display');
    playWipe(display, Array.from(display.querySelectorAll('.home-hero__word:not(.common-accent)')), {
      delay: 600,
      duration: 1050,
      onDone: () => hero.classList.add('is-brand-in'),
    });
    doneTimer = window.setTimeout(() => hero.classList.add('is-intro-done'), 3000);
  };

  Promise.all(clouds.map((image) => (image.decode ? image.decode().catch(() => {}) : null))).then(start);
  const startTimer = window.setTimeout(start, 900);
  cleanups.push(() => {
    window.clearTimeout(startTimer);
    window.clearTimeout(doneTimer);
  });

  const inner = hero.querySelector('.home-hero__inner');
  let height = 0;
  let lastProgress = -1;

  cleanups.push(onTick((state) => {
    if (state.resized) height = hero.offsetHeight;
    if (state.scroll > height && lastProgress === 1) return;

    const progress = clamp(state.scroll / (height * 0.8));
    if (progress === lastProgress) return;
    lastProgress = progress;

    inner.style.opacity = String(1 - Math.min(1, progress * 1.5));
    inner.style.transform = `translate3d(0, ${(-progress * state.height * 0.06).toFixed(1)}px, 0)`;
  }));

  observe([hero], {}, (entry) => hero.classList.toggle('is-offscreen', !entry.isIntersecting));
}

// Hero pointer trail: a short line of white light that follows the cursor and fades out.
// While the mouse button is held the line is solid blue: deep at the pointer, lighter as it ages.
// The sharp line and its glow are drawn on separate canvases; the glow one is small and blurred by CSS.
function initHeroTrail(canAnimate) {
  const hero = document.querySelector('[data-hero]');
  if (!hero || !canAnimate || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const layer = document.createElement('span');
  const layers = [
    { canvas: document.createElement('canvas'), context: null, density: 0.5, strokes: [[3, 0.62]], cores: [] },
    { canvas: document.createElement('canvas'), context: null, density: 2, strokes: [[3, 0.68]], cores: [[1, 1]] },
  ];
  layers.forEach((item) => {
    item.context = item.canvas.getContext('2d');
  });
  if (layers.some((item) => !item.context)) return;

  layer.className = 'home-hero__trail';
  layer.setAttribute('aria-hidden', 'true');
  layers[0].canvas.className = 'home-hero__trail-glow';
  layers.forEach((item) => layer.appendChild(item.canvas));
  hero.appendChild(layer);

  const points = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let last = null;
  let head = null;
  let isPressed = false;

  const resize = () => {
    width = hero.offsetWidth;
    height = hero.offsetHeight;
    layers.forEach((item) => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2) * (item.density / 2);
      item.canvas.width = Math.max(1, Math.floor(width * ratio));
      item.canvas.height = Math.max(1, Math.floor(height * ratio));
      item.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    });
  };

  // A cubic B-spline through the pointer positions, held at both ends, sampled at an even grain.
  // It rounds off the small wobbles of the hand, and the line always ends on the pointer.
  const trace = (controls) => {
    const first = controls[0];
    const final = controls[controls.length - 1];
    const knots = [first, first, ...controls, final, final];
    const samples = [];

    for (let index = 0; index + 3 < knots.length; index += 1) {
      const a = knots[index];
      const b = knots[index + 1];
      const c = knots[index + 2];
      const d = knots[index + 3];
      const steps = Math.max(1, Math.ceil(Math.hypot(c.x - b.x, c.y - b.y) / TRAIL_GRAIN));

      for (let step = index === 0 ? 0 : 1; step <= steps; step += 1) {
        const u = step / steps;
        const wa = (1 - u) ** 3 / 6;
        const wb = (3 * u ** 3 - 6 * u ** 2 + 4) / 6;
        const wc = (-3 * u ** 3 + 3 * u ** 2 + 3 * u + 1) / 6;
        const wd = u ** 3 / 6;
        samples.push({
          x: a.x * wa + b.x * wb + c.x * wc + d.x * wd,
          y: a.y * wa + b.y * wb + c.y * wc + d.y * wd,
          time: a.time * wa + b.time * wb + c.time * wc + d.time * wd,
          alpha: 0,
        });
      }
    }
    return samples;
  };

  // The fade toward the tail is built from strokes that all run on to the head: each starts a little
  // further along and adds a little opacity, so no stroke ends inside the line and the curve stays whole.
  const paint = (context, samples, lineWidth, strength, colour) => {
    const final = samples.length - 1;
    const bands = Math.min(TRAIL_BANDS, final);
    let covered = 0;

    context.lineWidth = lineWidth;
    context.strokeStyle = colour;
    for (let band = 0; band < bands && covered < 0.999; band += 1) {
      const from = Math.round((band * final) / bands);
      const level = samples[Math.min(final, Math.round(((band + 0.5) * final) / bands))].alpha * strength;
      if (level - covered < 0.004) continue;

      context.globalAlpha = 1 - (1 - level) / (1 - covered);
      covered = level;
      context.beginPath();
      context.moveTo(samples[from].x, samples[from].y);
      for (let index = from + 1; index <= final; index += 1) context.lineTo(samples[index].x, samples[index].y);
      context.stroke();
    }
    context.globalAlpha = 1;
  };

  // Colours what is already drawn along the curve without changing its opacity, piece by piece from
  // the tail, so the colour runs smoothly from aged to fresh.
  const tint = (context, samples, now) => {
    context.globalCompositeOperation = 'source-atop';
    context.lineWidth = TRAIL_TINT_WIDTH;
    for (let index = 1; index < samples.length; index += 1) {
      const age = clamp((now - samples[index].time) / TRAIL_LIFE);
      const channel = (at) => Math.round(TRAIL_FRESH[at] + (TRAIL_AGED[at] - TRAIL_FRESH[at]) * age);
      context.strokeStyle = `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
      context.beginPath();
      context.moveTo(samples[index - 1].x, samples[index - 1].y);
      context.lineTo(samples[index].x, samples[index].y);
      context.stroke();
    }
    context.globalCompositeOperation = 'source-over';
  };

  const draw = () => {
    const now = performance.now();
    while (points.length && now - points[0].time > TRAIL_LIFE) points.shift();
    if (points.length) points[0].isStart = true;
    if (head && now - head.time > TRAIL_LIFE) head = null;

    layers.forEach(({ context }) => {
      context.clearRect(0, 0, width, height);
      context.lineCap = 'round';
      context.lineJoin = 'round';
    });

    // A run is one unbroken stretch, held or not; where that changes the two runs share a point.
    const tip = points[points.length - 1];
    const trail = head && tip && (tip.x !== head.x || tip.y !== head.y) ? [...points, head] : points;
    const runs = [];
    trail.forEach((point, index) => {
      const before = trail[index - 1];
      if (point.isStart || !before) runs.push({ isHeld: point.isHeld, points: [point] });
      else if (point.isHeld !== before.isHeld) runs.push({ isHeld: point.isHeld, points: [before, point] });
      else runs[runs.length - 1].points.push(point);
    });

    const curves = runs
      .filter((run) => run.points.length > 1)
      .map((run) => ({ isHeld: run.isHeld, samples: trace(run.points) }));
    const total = curves.reduce((sum, curve) => sum + curve.samples.length, 0);
    let offset = 0;

    curves.forEach(({ isHeld, samples }) => {
      samples.forEach((sample, index) => {
        const fade = Math.max(0, 1 - (now - sample.time) / TRAIL_LIFE) ** 0.35;
        const taper = ((offset + index) / Math.max(1, total - 1)) ** 0.42;
        sample.alpha = Math.min(1, fade * taper * 1.18);
      });
      offset += samples.length;
      layers.forEach(({ context, strokes, cores }) => {
        [...strokes, ...cores].forEach(([lineWidth, strength]) => paint(context, samples, lineWidth, strength, '#fff'));
        if (isHeld) tint(context, samples, now);
      });
    });

    frame = points.length || head ? window.requestAnimationFrame(draw) : 0;
  };

  const onMove = (event) => {
    const bounds = hero.getBoundingClientRect();
    const moves = event.getCoalescedEvents?.() ?? [];
    const time = performance.now();

    (moves.length ? moves : [event]).forEach((move) => {
      const x = move.clientX - bounds.left;
      const y = move.clientY - bounds.top;
      if (x < 0 || x > bounds.width || y < 0 || y > bounds.height) {
        last = null;
        head = null;
        return;
      }

      head = { x, y, time, isStart: false, isHeld: isPressed };
      if (last && last.isHeld === isPressed && Math.hypot(x - last.x, y - last.y) < TRAIL_STEP) return;

      last = { x, y, time, isStart: !last, isHeld: isPressed };
      points.push(last);
    });

    if (points.length > TRAIL_LIMIT) points.splice(0, points.length - TRAIL_LIMIT);
    if ((points.length || head) && !frame) frame = window.requestAnimationFrame(draw);
  };

  const onDown = (event) => {
    if (event.button === 0 && event.pointerType === 'mouse' && hero.contains(event.target)) isPressed = true;
  };
  const onUp = () => {
    isPressed = false;
  };

  resize();
  const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(hero);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', onUp);

  cleanups.push(() => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('blur', onUp);
    window.cancelAnimationFrame(frame);
    resizeObserver?.disconnect();
    layer.remove();
  });
}

// Hero butterflies: one that the cursor comes near drifts over and circles it, then eases back onto its own route.
// The flight keeps its transform; the detour is added with the separate translate property.
function initHeroChase(canAnimate) {
  const hero = document.querySelector('[data-hero]');
  if (!hero || !canAnimate || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const flock = Array.from(hero.querySelectorAll('.home-hero-butterfly')).map((item, index) => ({
    item,
    mode: 'free',
    angle: index * Math.PI + 0.35,
    spin: index ? -1.9 : 2.3,
    x: 0,
    y: 0,
  }));
  if (!flock.length) return;

  let pointer = null;
  let isBusy = false;

  const place = (bird) => {
    bird.item.style.translate = `${bird.x.toFixed(1)}px ${bird.y.toFixed(1)}px`;
  };

  const free = (bird) => {
    bird.mode = 'free';
    bird.x = 0;
    bird.y = 0;
    bird.item.style.translate = '';
    bird.item.classList.remove('home-hero-butterfly--chasing');
  };

  const onMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  const onLeave = () => {
    pointer = null;
  };

  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);

  const unsubscribe = onTick((state) => {
    if (!pointer && !isBusy) return;

    const bounds = hero.getBoundingClientRect();
    const isInside = Boolean(pointer) && pointer.x >= bounds.left && pointer.x <= bounds.right && pointer.y >= bounds.top && pointer.y <= bounds.bottom;
    const seconds = Math.min(state.delta, 50) / 1000;
    const follow = 1 - Math.exp(-seconds * CHASE_FOLLOW);
    const settle = 1 - Math.exp(-seconds * CHASE_RETURN);
    isBusy = false;

    flock.forEach((bird) => {
      const rect = bird.item.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const distance = isInside ? Math.hypot(pointer.x - centerX, pointer.y - centerY) : Infinity;

      if (bird.mode !== 'chasing' && distance <= CHASE_NEAR && Number(getComputedStyle(bird.item).opacity) >= 0.3) {
        bird.mode = 'chasing';
        bird.item.classList.add('home-hero-butterfly--chasing');
      } else if (bird.mode === 'chasing' && distance > CHASE_FAR) {
        bird.mode = 'returning';
        bird.item.classList.remove('home-hero-butterfly--chasing');
      }

      if (bird.mode === 'chasing') {
        bird.angle += bird.spin * seconds;
        bird.x += (pointer.x + Math.cos(bird.angle) * 44 - (centerX - bird.x) - bird.x) * follow;
        bird.y += (pointer.y + Math.sin(bird.angle) * 28 - (centerY - bird.y) - bird.y) * follow;
        place(bird);
        isBusy = true;
      } else if (bird.mode === 'returning') {
        bird.x -= bird.x * settle;
        bird.y -= bird.y * settle;
        if (Math.hypot(bird.x, bird.y) < 0.5) {
          free(bird);
        } else {
          place(bird);
          isBusy = true;
        }
      }
    });
  });

  cleanups.push(() => {
    unsubscribe();
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('blur', onLeave);
    flock.forEach(free);
  });
}

// Hero arc: a chip hops once when the pointer comes onto it; the hop always plays to its end.
function initArcHop(canAnimate) {
  const arc = document.querySelector('.home-hero-arc');
  if (!arc || !canAnimate) return;

  const onOver = (event) => {
    const item = event.target instanceof Element ? event.target.closest('.home-hero-arc__item') : null;
    if (item && !item.classList.contains('is-hopping')) item.classList.add('is-hopping');
  };
  const onEnd = (event) => {
    if (event.animationName !== 'home-arc-hop') return;
    event.target.closest('.home-hero-arc__item')?.classList.remove('is-hopping');
  };

  arc.addEventListener('pointerover', onOver);
  arc.addEventListener('animationend', onEnd);
  cleanups.push(() => {
    arc.removeEventListener('pointerover', onOver);
    arc.removeEventListener('animationend', onEnd);
    arc.querySelectorAll('.is-hopping').forEach((item) => item.classList.remove('is-hopping'));
  });
}

// Brand row: the marks light up one after another, with a dark beat in between.
function initBrands(canAnimate) {
  const items = Array.from(document.querySelectorAll('[data-brands] .home-brands__item'));
  if (!items.length || !canAnimate) return;

  let next = 0;
  let timer = 0;

  const light = () => {
    items.forEach((item, index) => item.classList.toggle('is-active', index === next));
    next = (next + 1) % items.length;
    timer = window.setTimeout(() => {
      items.forEach((item) => item.classList.remove('is-active'));
      timer = window.setTimeout(light, 1000);
    }, 1100);
  };

  light();
  cleanups.push(() => {
    window.clearTimeout(timer);
    items.forEach((item) => item.classList.remove('is-active'));
  });
}

// Service scenes in view lean a little toward the cursor.
function initSceneTilt(canAnimate) {
  if (!canAnimate || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const scenes = Array.from(document.querySelectorAll('[data-scene]'))
    .map((element) => ({ element, lifts: Array.from(element.querySelectorAll('[data-scene-lift]')), x: 0, y: 0 }))
    .filter((scene) => scene.lifts.length);
  if (!scenes.length) return;

  let pointer = null;
  const onMove = (event) => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  window.addEventListener('pointermove', onMove, { passive: true });

  const unsubscribe = onTick((state) => {
    if (!pointer) return;
    const follow = 1 - Math.exp((-Math.min(state.delta, 50) / 1000) * 4);

    scenes.forEach((scene) => {
      if (!scene.element.classList.contains('is-playing')) return;

      const rect = scene.element.getBoundingClientRect();
      const offsetX = (pointer.x - rect.left - rect.width / 2) / (state.width / 2);
      const offsetY = (pointer.y - rect.top - rect.height / 2) / (state.height / 2);
      const targetX = Math.max(-1, Math.min(1, offsetX)) * 8;
      const targetY = Math.max(-1, Math.min(1, offsetY)) * -6;
      if (Math.abs(targetX - scene.x) < 0.01 && Math.abs(targetY - scene.y) < 0.01) return;

      scene.x += (targetX - scene.x) * follow;
      scene.y += (targetY - scene.y) * follow;
      const lean = `perspective(900px) rotateY(${scene.x.toFixed(2)}deg) rotateX(${scene.y.toFixed(2)}deg)`;
      scene.lifts.forEach((lift) => {
        lift.style.transform = lean;
      });
    });
  });

  cleanups.push(() => {
    unsubscribe();
    window.removeEventListener('pointermove', onMove);
    scenes.forEach((scene) => {
      scene.lifts.forEach((lift) => {
        lift.style.transform = '';
      });
    });
  });
}

function initQuickMenu() {
  const menu = document.querySelector('[data-quick-menu]');
  if (!menu) return;

  const toggle = menu.querySelector('[data-quick-toggle]');
  const progress = menu.querySelector('[data-quick-progress]');
  let pageHeight = 1;
  let isVisible = null;
  let lastProgress = -1;

  cleanups.push(onTick((state) => {
    if (state.resized) {
      pageHeight = Math.max(1, document.documentElement.scrollHeight - state.height);
    }

    const nextVisible = state.scroll > state.height * 0.6;
    if (nextVisible !== isVisible) {
      isVisible = nextVisible;
      menu.classList.toggle('is-visible', nextVisible);
      if (!nextVisible) menu.classList.remove('is-open');
    }

    const nextProgress = Math.round(clamp(state.scroll / pageHeight) * 200) / 200;
    if (progress && nextProgress !== lastProgress) {
      lastProgress = nextProgress;
      progress.style.strokeDashoffset = String(1 - nextProgress);
      menu.classList.toggle('is-complete', nextProgress >= 1);
    }
  }));

  const setOpen = (isOpen) => {
    menu.classList.toggle('is-open', isOpen);
    toggle?.setAttribute('aria-expanded', String(isOpen));
  };
  const onToggle = () => setOpen(!menu.classList.contains('is-open'));
  const onOutside = (event) => {
    if (event.target instanceof Node && !menu.contains(event.target)) setOpen(false);
  };

  toggle?.addEventListener('click', onToggle);
  document.addEventListener('click', onOutside);
  cleanups.push(() => {
    toggle?.removeEventListener('click', onToggle);
    document.removeEventListener('click', onOutside);
    menu.classList.remove('is-complete');
  });
}

// Home: fetches and decodes below-the-fold images while idle so sections do not stall on first view.
function initPrewarm() {
  if (!document.querySelector('[data-hero]')) return;

  const images = Array.from(document.querySelectorAll('main img[loading="lazy"]'));
  let index = 0;
  let timer = 0;
  let isCancelled = false;

  const next = () => {
    if (isCancelled || index >= images.length) return;
    const image = images[index];
    index += 1;
    image.loading = 'eager';
    const proceed = () => {
      timer = window.setTimeout(next, 60);
    };
    if (image.decode) image.decode().then(proceed, proceed);
    else proceed();
  };
  const start = () => {
    timer = window.setTimeout(next, 1500);
  };

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });

  cleanups.push(() => {
    isCancelled = true;
    window.clearTimeout(timer);
    window.removeEventListener('load', start);
  });
}

function initAmbient(canAnimate) {
  if (!canAnimate) return;

  const scenes = Array.from(document.querySelectorAll('[data-scene]:not([data-scene-managed])'));
  observe(scenes, { threshold: 0 }, (entry) => entry.target.classList.toggle('is-playing', entry.isIntersecting));

  const ambient = Array.from(document.querySelectorAll('[data-ambient]'));
  observe(ambient, {}, (entry) => entry.target.classList.toggle('is-offscreen', !entry.isIntersecting));
}

function init() {
  const canAnimate = !reduceMotion.matches;

  cleanups.forEach((cleanup) => cleanup());
  cleanups = [];
  document.documentElement.classList.toggle('has-motion', canAnimate);

  initReveal(canAnimate);
  initHero(canAnimate);
  initHeroTrail(canAnimate);
  initHeroChase(canAnimate);
  initArcHop(canAnimate);
  initBrands(canAnimate);
  initQuickMenu();
  initAmbient(canAnimate);
  initSceneTilt(canAnimate);
  initPrewarm();

  window.gooddailyMotionReady = true;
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
