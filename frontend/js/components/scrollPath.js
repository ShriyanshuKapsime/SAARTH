// Scroll-driven organic SVG trace (inspired by Skiper19 LinePath behavior)
// No pre-drawn static track behind it; the trace flows naturally as you scroll.
export function initScrollPath() {
  const container = document.querySelector('.journey-canvas');
  const path = document.querySelector('.journey-path-stroke');
  if (!container || !path) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reducedMotion.matches) {
    path.style.strokeDasharray = 'none';
    path.style.strokeDashoffset = '0';
    return;
  }

  // Initial subtle reveal in the Hero loop once preloader finishes
  let currentProgress = 0.08;
  let targetProgress = 0.2;
  let animFrameId = null;

  const computeTarget = () => {
    const rect = container.getBoundingClientRect();
    const scrollableDistance = Math.max(rect.height - window.innerHeight, 1);
    const scrolled = Math.min(Math.max(-rect.top, 0), scrollableDistance);
    const ratio = scrolled / scrollableDistance;
    // Start cleanly inside Hero curve (0.18) and flow smoothly to 1.0 by bottom
    return 0.18 + 0.82 * ratio;
  };

  const applyProgress = (p) => {
    const clamped = Math.min(1, Math.max(0.05, p));
    path.style.strokeDasharray = '1';
    path.style.strokeDashoffset = String((1 - clamped).toFixed(4));
  };

  const step = () => {
    targetProgress = computeTarget();
    const diff = targetProgress - currentProgress;
    if (Math.abs(diff) < 0.0008) {
      currentProgress = targetProgress;
      applyProgress(currentProgress);
      animFrameId = null;
      return;
    }
    currentProgress += diff * 0.14;
    applyProgress(currentProgress);
    animFrameId = requestAnimationFrame(step);
  };

  const schedule = () => {
    if (!animFrameId) {
      animFrameId = requestAnimationFrame(step);
    }
  };

  applyProgress(currentProgress);
  window.addEventListener('saarth:preloader-done', schedule, { once: true });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });

  // Fallback trigger in case preloader already finished
  setTimeout(schedule, 450);
}
