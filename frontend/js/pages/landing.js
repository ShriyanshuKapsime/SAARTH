import { initPreloader } from '../components/preloader.js';
import { initScrollPath } from '../components/scrollPath.js';
import { initTextReveal } from '../components/textReveal.js';
import { initAuthModal } from '../components/authModal.js';
import { initVignetteBloomHero } from '../components/vignetteBloomCanvas.js';
import { initTextScrollParallax } from '../components/textScrollParallax.js';
import { initSiteTranslator } from '../components/siteTranslator.js';

function initFloatingNavbar() {
  const nav = document.getElementById('saarth-scroll-nav');
  const hero = document.querySelector('.hero');
  if (!nav || !hero) return;

  const update = () => {
    const threshold = Math.max(220, hero.offsetHeight * 0.68);
    const show = window.scrollY >= threshold;
    nav.classList.toggle('saarth-scroll-nav--visible', show);
    nav.setAttribute('aria-hidden', String(!show));
  };

  let ticking = false;
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(() => {
        update();
        ticking = false;
      });
    }
  };

  update();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
}

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .then((reg) => reg.update().catch(() => {}))
    .catch(() => {});
}

initPreloader();
initScrollPath();
initTextReveal();
initAuthModal();
initVignetteBloomHero('hero-vignette-bloom');
initTextScrollParallax();
initFloatingNavbar();
initSiteTranslator();
