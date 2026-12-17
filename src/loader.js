// Hides the inline loader in index.html once the page is ready to show.
const MIN_VISIBLE_MS = 900; // avoid a flash on fast loads
const start = performance.now();
let hidden = false;

export function hideLoader() {
  if (hidden) return;
  hidden = true;
  const el = document.getElementById('loader');
  const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - start));
  setTimeout(() => {
    // two frames so the first WebGL frame has painted underneath
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document.documentElement.classList.remove('is-loading');
        if (!el) return;
        el.classList.add('is-done');
        el.setAttribute('aria-hidden', 'true');
        el.addEventListener('transitionend', () => el.remove(), { once: true });
        setTimeout(() => el.remove(), 1200); // reduced motion has no transition
      }),
    );
  }, wait);
}

// Safety net: never trap the visitor behind the loader
setTimeout(hideLoader, 10000);
