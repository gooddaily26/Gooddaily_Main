// Reading progress bar for post pages.
import { onTick } from './smooth-scroll.js';

let unsubscribe;

function init() {
  unsubscribe?.();
  unsubscribe = undefined;

  const bar = document.querySelector('[data-article-progress] span');
  const article = document.querySelector('[data-article]');
  if (!bar || !article) return;

  let top = 0;
  let distance = 0;
  let lastProgress = -1;

  unsubscribe = onTick((state) => {
    if (state.resized) {
      top = article.getBoundingClientRect().top + window.scrollY;
      distance = article.offsetHeight - state.height * 0.6;
      lastProgress = -1;
    }

    const progress = distance > 0 ? Math.min(1, Math.max(0, (state.scroll - top) / distance)) : 0;
    if (progress === lastProgress) return;
    lastProgress = progress;
    bar.style.transform = `scaleX(${progress.toFixed(4)})`;
  });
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
if (document.readyState !== 'loading') initOnce();
