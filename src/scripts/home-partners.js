// Home partners: staged entrance, tile turns, pointer lean, keyboard focus and scroll drift for the curved logo wall.
import { onTick } from './smooth-scroll.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const compactLayout = window.matchMedia('(max-width: 600px)');

const ENTER_RATIO = 0.25;
const FIRST_FLIP_DELAY = 2200;
const FLIP_INTERVAL = 2400;
const FLIP_HOLD = 2000;
const FLIP_DURATION = 700;
const TAP_HOLD = 2800;
const HOVER_POLL = 250;
const RATE_EASE = 240;
const DRIFT_GAIN = 50;
const DRIFT_DEADZONE = 0.5;
const GLIDE_EASE = 190;
const LEAN_EASE = 380;
const LEAN_TURN = 2.2;
const LEAN_TILT = 1.4;
const COMPACT_COLUMNS = 3;
const TRACK_SETS = 3;

// Columns that repeat the same partners drift as one group, so their copies keep half a loop apart.
const GROUPS = [
  { members: [0, 4], weight: 1, ease: 170 },
  { members: [1, 3], weight: 0.74, ease: 230 },
  { members: [2], weight: 0.9, ease: 200 },
];

let teardown = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function createWall(stage) {
  const section = stage.closest('.home-partners') || stage;
  const wall = stage.querySelector('.home-partner-wall');

  const columns = Array.from(stage.querySelectorAll('.home-partner-column')).map((element) => ({
    element,
    shift: element.querySelector('.home-partner-column__shift'),
    track: element.querySelector('.home-partner-track'),
    tiles: Array.from(element.querySelectorAll('.home-partner-tile')),
    group: null,
    animation: undefined,
  }));

  const groups = GROUPS.map((config) => {
    const group = {
      columns: config.members.map((index) => columns[index]).filter(Boolean),
      sign: config.members[0] % 2 === 0 ? 1 : -1,
      weight: config.weight,
      ease: config.ease,
      offset: 0,
      glide: 0,
      glideGoal: 0,
      shown: 0,
      rate: 1,
      rateGoal: 1,
      isSynced: false,
    };
    group.columns.forEach((column) => {
      column.group = group;
    });
    return group;
  });

  const settleTimers = new Map();
  const holdTimers = new Map();

  let isInView = false;
  let hasEntered = false;
  let unsubscribe = null;
  let flipTimer = 0;
  let lastColumn = null;
  let lastPartner = '';
  let hoverTile = null;
  let hoverGroup = null;
  let hoverPoll = 0;
  let focusTile = null;
  let focusGroup = null;
  let tapTile = null;
  let tapGroup = null;
  let tapTimer = 0;
  let pointerType = '';
  let pointerX = 0;
  let pointerY = 0;
  let isPointerNear = false;
  let leanTurn = 0;
  let leanTilt = 0;
  let activeCount = compactLayout.matches ? COMPACT_COLUMNS : columns.length;
  let driftMax = compactLayout.matches ? 40 : 60;
  let viewHeight = window.innerHeight;
  let stageTop = 0;
  let stageHeight = 1;
  let stageCenter = 0;
  let stageReach = 1;

  // A tile turned again while it is still turning back shows its back face without the usual delay.
  function flip(tile) {
    const isResumed = settleTimers.has(tile);
    window.clearTimeout(settleTimers.get(tile));
    settleTimers.delete(tile);
    tile.classList.toggle('is-resumed', isResumed);
    tile.classList.add('is-active', 'is-flipped');
  }

  function unflip(tile) {
    if (!tile.classList.contains('is-flipped')) return;
    tile.classList.remove('is-flipped', 'is-resumed');
    settleTimers.set(tile, window.setTimeout(() => {
      settleTimers.delete(tile);
      tile.classList.remove('is-active');
    }, FLIP_DURATION + 80));
  }

  // Turns a tile back once nothing holds it: pointer, keyboard, tap or a timed turn.
  function release(tile) {
    if (tile === hoverTile || tile === focusTile || tile === tapTile || holdTimers.has(tile)) return;
    unflip(tile);
  }

  function syncRates() {
    groups.forEach((group) => {
      group.rateGoal = group === hoverGroup || group === focusGroup || group === tapGroup ? 0 : 1;
    });
  }

  // The wall is turned in 3D, so the tile under a point is found from the projected boxes
  // rather than from the browser's own hit testing.
  function locate(x, y) {
    let column = null;
    let tile = null;

    for (let index = 0; index < activeCount && !column; index += 1) {
      const rect = columns[index].element.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right) column = columns[index];
    }

    if (column) {
      for (let index = 0; index < column.tiles.length && !tile; index += 1) {
        const rect = column.tiles[index].getBoundingClientRect();
        if (y >= rect.top && y <= rect.bottom && x >= rect.left && x <= rect.right) tile = column.tiles[index];
      }
    }

    return { column, tile };
  }

  // Picks a tile that stays inside the clear band of the stage for the whole turn.
  function pickTile() {
    const stageRect = stage.getBoundingClientRect();
    const fade = stageRect.height * 0.19;
    const top = Math.max(stageRect.top + fade, 0);
    const bottom = Math.min(stageRect.bottom - fade, viewHeight);
    const pool = [];

    columns.slice(0, activeCount).forEach((column) => {
      if (column === lastColumn || column.group.rateGoal === 0) return;

      column.tiles.forEach((tile) => {
        if (tile.dataset.partner === lastPartner || tile.classList.contains('is-active')) return;

        const rect = tile.getBoundingClientRect();
        const lead = column.group.sign * rect.height * 0.6;
        if (Math.min(rect.top, rect.top + lead) < top) return;
        if (Math.max(rect.bottom, rect.bottom + lead) > bottom) return;
        pool.push({ tile, column });
      });
    });

    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }

  function autoFlip() {
    flipTimer = window.setTimeout(autoFlip, FLIP_INTERVAL);
    if (document.hidden) return;

    const pick = pickTile();
    if (!pick) return;

    const { tile, column } = pick;
    lastColumn = column;
    lastPartner = tile.dataset.partner;
    flip(tile);
    holdTimers.set(tile, window.setTimeout(() => {
      holdTimers.delete(tile);
      release(tile);
    }, FLIP_DURATION + FLIP_HOLD));
  }

  function startFlips(delay) {
    window.clearTimeout(flipTimer);
    flipTimer = window.setTimeout(autoFlip, delay);
  }

  function stopFlips() {
    window.clearTimeout(flipTimer);
    flipTimer = 0;
  }

  function setHover(isInside) {
    const { column, tile } = isInside ? locate(pointerX, pointerY) : { column: null, tile: null };

    if (tile !== hoverTile) {
      const previous = hoverTile;
      hoverTile = tile;
      if (previous) {
        previous.classList.remove('is-hovered');
        release(previous);
      }
      if (tile) {
        tile.classList.add('is-hovered');
        flip(tile);
      }
    }

    hoverGroup = column ? column.group : null;
    syncRates();
  }

  function stopHover() {
    window.clearInterval(hoverPoll);
    hoverPoll = 0;
    setHover(false);
  }

  // Keyboard focus lands on a flat stop. The copy of its partner nearest the middle of the column
  // is the one that turns, and the column glides until that copy sits on the centre line.
  function setFocus(source) {
    const column = source ? columns[Number(source.dataset.column)] || null : null;
    const group = column ? column.group : null;
    let tile = null;

    if (column) {
      // Distances are taken in the column's own plane, from the track position and the loop's
      // current travel, so the turn of the column and the perspective do not skew them.
      // The coast is how far the loop still runs while it slows to a stop.
      const travel = new DOMMatrixReadOnly(window.getComputedStyle(column.track).transform).m42;
      const origin = column.track.offsetTop + travel - column.shift.offsetHeight / 2;
      const timing = column.animation && column.animation.effect ? column.animation.effect.getComputedTiming() : null;
      const loop = column.track.offsetHeight / TRACK_SETS;
      const coast = timing && timing.duration ? group.sign * (loop / timing.duration) * RATE_EASE * group.rate : 0;
      let nearest = Infinity;

      column.tiles.forEach((item) => {
        if (item.dataset.partner !== source.dataset.partner) return;
        const distance = origin + coast + item.offsetTop + item.offsetHeight / 2;
        if (Math.abs(distance) < Math.abs(nearest)) {
          nearest = distance;
          tile = item;
        }
      });

      group.glideGoal = tile ? -nearest : 0;
    }

    if (focusGroup && focusGroup !== group) focusGroup.glideGoal = 0;
    focusGroup = group;

    if (tile !== focusTile) {
      const previous = focusTile;
      focusTile = tile;
      if (previous) {
        previous.classList.remove('is-focused');
        release(previous);
      }
      if (tile) {
        tile.classList.add('is-focused');
        flip(tile);
      }
    }

    syncRates();
  }

  // Touch has no hover: a tap turns the tile and holds its column for a moment.
  function setTap(tile) {
    window.clearTimeout(tapTimer);
    tapTimer = 0;

    const previous = tapTile;
    const column = tile ? columns.find((item) => item.element.contains(tile)) : null;
    tapTile = tile;
    tapGroup = column ? column.group : null;

    if (previous && previous !== tile) release(previous);
    if (tile) {
      flip(tile);
      tapTimer = window.setTimeout(() => setTap(null), TAP_HOLD);
    }

    syncRates();
  }

  function readAnimation(column) {
    if (typeof column.track.getAnimations !== 'function') return null;
    const animation = column.track.getAnimations()[0];
    return animation && typeof animation.updatePlaybackRate === 'function' ? animation : null;
  }

  // Columns shown again after a layout change restart their loop; this puts a group back in step
  // and at the speed the group is running at.
  function syncGroup(group) {
    group.isSynced = true;
    let lead = null;

    group.columns.forEach((column) => {
      if (column.animation === undefined) column.animation = readAnimation(column);
      if (!column.animation) return;
      if (group.rate !== 1) column.animation.updatePlaybackRate(group.rate);
      if (!lead) {
        lead = column.animation;
        return;
      }
      column.animation.currentTime = lead.currentTime;
    });
  }

  function measure(state) {
    const rect = stage.getBoundingClientRect();
    activeCount = compactLayout.matches ? COMPACT_COLUMNS : columns.length;
    driftMax = compactLayout.matches ? 40 : 60;
    viewHeight = state.height;
    stageTop = rect.top + state.scroll;
    stageHeight = rect.height || 1;
    stageCenter = rect.left + rect.width / 2;
    stageReach = (wall ? wall.offsetWidth : rect.width) / 2 || 1;

    columns.forEach((column) => {
      column.animation = undefined;
    });
    groups.forEach((group) => {
      group.isSynced = false;
    });
  }

  function update(state) {
    if (state.resized) measure(state);

    const speed = Math.abs(state.velocity) < DRIFT_DEADZONE ? 0 : state.velocity / state.delta;
    const drift = driftMax * Math.tanh((speed * DRIFT_GAIN) / driftMax);

    for (let index = 0; index < groups.length; index += 1) {
      const group = groups[index];
      const goal = drift * group.sign * group.weight;

      if (!group.isSynced) syncGroup(group);

      if (group.offset !== goal) {
        let next = group.offset + (goal - group.offset) * (1 - Math.exp(-state.delta / group.ease));
        if (goal === 0 && Math.abs(next) < 0.05) next = 0;
        group.offset = next;
      }

      if (group.glide !== group.glideGoal) {
        let next = group.glide + (group.glideGoal - group.glide) * (1 - Math.exp(-state.delta / GLIDE_EASE));
        if (Math.abs(next - group.glideGoal) < 0.1) next = group.glideGoal;
        group.glide = next;
      }

      const shown = group.offset + group.glide;
      if (shown !== group.shown) {
        group.shown = shown;
        const transform = `translate3d(0, ${shown.toFixed(2)}px, 0)`;
        for (let item = 0; item < group.columns.length; item += 1) {
          group.columns[item].shift.style.transform = transform;
        }
      }

      if (group.rate !== group.rateGoal) {
        let rate = group.rate + (group.rateGoal - group.rate) * (1 - Math.exp(-state.delta / RATE_EASE));
        if (Math.abs(rate - group.rateGoal) < 0.01) rate = group.rateGoal;
        group.rate = rate;
        for (let item = 0; item < group.columns.length; item += 1) {
          const column = group.columns[item];
          if (column.animation) column.animation.updatePlaybackRate(rate);
        }
      }
    }

    if (!wall) return;

    // Pointer lean: the wall turns a little to face the cursor.
    let turnGoal = 0;
    let tiltGoal = 0;
    if (isPointerNear) {
      const middle = stageTop - state.scroll + stageHeight / 2;
      turnGoal = clamp((pointerX - stageCenter) / stageReach, -1, 1) * LEAN_TURN;
      tiltGoal = clamp((middle - pointerY) / (stageHeight / 2), -1, 1) * LEAN_TILT;
    }

    if (leanTurn !== turnGoal || leanTilt !== tiltGoal) {
      const blend = 1 - Math.exp(-state.delta / LEAN_EASE);
      leanTurn += (turnGoal - leanTurn) * blend;
      leanTilt += (tiltGoal - leanTilt) * blend;
      if (Math.abs(leanTurn - turnGoal) < 0.002) leanTurn = turnGoal;
      if (Math.abs(leanTilt - tiltGoal) < 0.002) leanTilt = tiltGoal;
      wall.style.transform = `rotateX(${leanTilt.toFixed(3)}deg) rotateY(${leanTurn.toFixed(3)}deg)`;
    }
  }

  function settle() {
    groups.forEach((group) => {
      group.rateGoal = 1;
      group.glideGoal = 0;
      group.glide = 0;
      group.offset = 0;
      group.shown = 0;
      group.isSynced = false;
      if (group.rate !== 1) {
        group.rate = 1;
        group.columns.forEach((column) => {
          if (column.animation) column.animation.updatePlaybackRate(1);
        });
      }
      group.columns.forEach((column) => {
        column.shift.style.transform = 'translate3d(0, 0, 0)';
      });
    });

    leanTurn = 0;
    leanTilt = 0;
    isPointerNear = false;
    if (wall) wall.style.transform = 'rotateX(0deg) rotateY(0deg)';
  }

  function setInView(next) {
    if (next === isInView) return;
    isInView = next;
    stage.classList.toggle('is-offscreen', !isInView);

    if (isInView) {
      unsubscribe = onTick(update);
      if (hasEntered) startFlips(FLIP_INTERVAL / 2);
      return;
    }

    if (unsubscribe) unsubscribe();
    unsubscribe = null;
    stopFlips();
    stopHover();
    setTap(null);
    if (!focusTile) settle();
  }

  function enter() {
    if (hasEntered) return;
    hasEntered = true;
    stage.classList.add('is-entered');
    startFlips(FIRST_FLIP_DELAY);
  }

  const observer = new IntersectionObserver((entries) => {
    const entry = entries[entries.length - 1];
    setInView(entry.isIntersecting);
    if (entry.isIntersecting && entry.intersectionRatio >= ENTER_RATIO) enter();
  }, { threshold: [0, ENTER_RATIO] });

  // Tiles also drift under a resting pointer, so the hover is checked again on a slow poll.
  const onPointerMove = (event) => {
    if (event.pointerType !== 'mouse' || !finePointer.matches) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    setHover(true);
    if (!hoverPoll) hoverPoll = window.setInterval(() => setHover(true), HOVER_POLL);
  };

  const onPointerDown = (event) => {
    pointerType = event.pointerType;
  };

  // A second tap on the same tile, or a tap beside the tiles, turns the tapped tile back at once.
  const onClick = (event) => {
    if (pointerType === 'mouse' && finePointer.matches) return;
    const tile = locate(event.clientX, event.clientY).tile;
    if (tile && tile !== tapTile) {
      setTap(tile);
      return;
    }
    window.clearTimeout(holdTimers.get(tapTile));
    holdTimers.delete(tapTile);
    setTap(null);
  };

  const onFocusIn = (event) => {
    const stop = event.target.closest('.home-partner-surface__stop');
    if (!stop || !stop.matches(':focus-visible')) return;
    setFocus(stop);
  };

  const onFocusOut = (event) => {
    if (event.relatedTarget && stage.contains(event.relatedTarget)) return;
    setFocus(null);
  };

  const onSectionMove = (event) => {
    if (event.pointerType !== 'mouse' || !finePointer.matches) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    isPointerNear = true;
  };

  const onSectionLeave = () => {
    isPointerNear = false;
  };

  stage.classList.add('is-armed', 'is-offscreen');
  stage.addEventListener('pointermove', onPointerMove, { passive: true });
  stage.addEventListener('pointerleave', stopHover, { passive: true });
  stage.addEventListener('pointerdown', onPointerDown, { passive: true });
  stage.addEventListener('click', onClick, { passive: true });
  stage.addEventListener('focusin', onFocusIn);
  stage.addEventListener('focusout', onFocusOut);
  section.addEventListener('pointermove', onSectionMove, { passive: true });
  section.addEventListener('pointerleave', onSectionLeave, { passive: true });
  observer.observe(stage);

  return () => {
    observer.disconnect();
    stage.removeEventListener('pointermove', onPointerMove);
    stage.removeEventListener('pointerleave', stopHover);
    stage.removeEventListener('pointerdown', onPointerDown);
    stage.removeEventListener('click', onClick);
    stage.removeEventListener('focusin', onFocusIn);
    stage.removeEventListener('focusout', onFocusOut);
    section.removeEventListener('pointermove', onSectionMove);
    section.removeEventListener('pointerleave', onSectionLeave);
    if (unsubscribe) unsubscribe();
    stopFlips();
    stopHover();
    setTap(null);
    setFocus(null);
    settle();
    settleTimers.forEach((timer) => window.clearTimeout(timer));
    holdTimers.forEach((timer) => window.clearTimeout(timer));
    if (wall) wall.style.removeProperty('transform');
    columns.forEach((column) => {
      column.shift.style.removeProperty('transform');
      column.tiles.forEach((tile) => tile.classList.remove('is-active', 'is-flipped', 'is-resumed', 'is-hovered', 'is-focused'));
    });
    stage.classList.remove('is-armed', 'is-entered', 'is-offscreen');
  };
}

function init() {
  if (teardown) teardown();
  teardown = null;

  const stage = document.querySelector('.home-partner-stage');
  const canAnimate = document.documentElement.classList.contains('has-motion') && !reduceMotion.matches;
  if (!stage || !canAnimate || !('IntersectionObserver' in window)) return;
  if (window.getComputedStyle(stage).display === 'none') return;

  teardown = createWall(stage);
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
