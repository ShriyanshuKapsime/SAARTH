export function initPreloader() {
  const preloader = document.getElementById('saarth-preloader');
  if (!preloader) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const letters = preloader.querySelectorAll('.preloader-letter');
  const stairs = preloader.querySelectorAll('.preloader-stair');

  letters.forEach((el, idx) => {
    el.style.transitionDelay = `${idx * 130}ms`;
  });

  stairs.forEach((stair, idx) => {
    stair.style.transitionDelay = `${idx * 70}ms`;
  });

  const runSequence = () => {
    if (reducedMotion) {
      preloader.classList.add('preloader--hidden');
      preloader.setAttribute('aria-hidden', 'true');
      document.body.classList.add('saarth-revealed');
      window.dispatchEvent(new CustomEvent('saarth:preloader-done'));
      return;
    }

    // Step 1: Animate S-A-A-R-T-H slowly left to right on #472d30 curtain
    requestAnimationFrame(() => {
      preloader.classList.add('preloader--typing');
    });

    // Step 2: Hold briefly after SAARTH settles, then fade center & raise stairs sequentially
    setTimeout(() => {
      preloader.classList.add('preloader--hidden');
      preloader.setAttribute('aria-hidden', 'true');
      document.body.classList.add('saarth-revealed');
      window.dispatchEvent(new CustomEvent('saarth:preloader-done'));
    }, 1450);
  };

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    requestAnimationFrame(runSequence);
  } else {
    document.addEventListener('DOMContentLoaded', runSequence, { once: true });
  }
}
