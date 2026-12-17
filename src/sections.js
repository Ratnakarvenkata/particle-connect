// Portfolio sections below the hero: scroll reveal + footer year.
// Content stays visible if JS fails, because the hidden state is only applied once this runs.
export function initSections() {
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sections = document.querySelectorAll('.split');
  if (reduced || !('IntersectionObserver' in window)) return;

  document.documentElement.classList.add('reveal-ready');
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -12% 0px', threshold: 0.08 },
  );
  sections.forEach((s) => io.observe(s));
}

// Pause the WebGL hero while it is scrolled out of view.
export function observeHero(heroEl, experience) {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(
    ([entry]) => experience.setInView(entry.isIntersecting),
    { threshold: 0.05 },
  );
  io.observe(heroEl);
}
