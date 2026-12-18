// Skiper31-Inspired Text & Icon Scroll Parallax (Float-and-Settle Variants V1, V2, V3)
// Characters & workflow icons move, rotate, and scale smoothly based on scroll position
// until settling flush into their final reading alignment.

function splitGraphemes(text, lang = 'en') {
  const str = String(text || '');
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter(lang || 'en', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (s) => s.segment);
  }
  return Array.from(str);
}

export function initTextScrollParallax() {
  const headingEl = document.querySelector('[data-skiper31-heading]');
  const workflowRows = Array.from(document.querySelectorAll('[data-skiper31-row]'));
  if (!headingEl && !workflowRows.length) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Variant 1: Split heading graphemes around centerIndex
  let charNodes = [];
  let charCenter = 0;

  function buildHeadingNodes(text, lang = 'en') {
    if (!headingEl) return;
    const raw = String(text || '').trim();
    const chars = splitGraphemes(raw, lang);
    charCenter = Math.floor(chars.length / 2);
    headingEl.setAttribute('aria-label', raw);
    headingEl.textContent = '';

    charNodes = chars.map((ch, idx) => {
      const span = document.createElement('span');
      span.className = ch === ' ' ? 's31-char s31-char--space' : 's31-char';
      span.textContent = ch === ' ' ? '\u00A0' : ch;
      span.setAttribute('aria-hidden', 'true');
      span.setAttribute('data-no-site-translate', 'true');
      headingEl.appendChild(span);
      return { el: span, dist: idx - charCenter };
    });
  }

  if (headingEl) {
    const origRaw = headingEl.textContent.trim();
    headingEl.dataset.skiper31Raw = origRaw;
    buildHeadingNodes(origRaw, 'en');

    headingEl.addEventListener('saarth:rebuild-heading', (e) => {
      const nextText = e?.detail?.text || headingEl.dataset.skiper31Raw || '';
      const nextLang = e?.detail?.lang || 'en';
      buildHeadingNodes(nextText, nextLang);
      updateTransforms();
    });
  }

  let ticking = false;

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  function updateTransforms() {
    if (reducedMotion) return;
    const vh = window.innerHeight || 800;

    // Variant 1: Heading character scatter & rotateX settling cleanly by mid-viewport
    if (headingEl && charNodes.length) {
      const r = headingEl.getBoundingClientRect();
      const settle = clamp01((vh * 0.94 - r.top) / (vh * 0.36));
      const inv = 1 - settle;

      for (const node of charNodes) {
        const tx = node.dist * 26 * inv;
        const rx = node.dist * 34 * inv;
        const ty = Math.abs(node.dist) * 3.5 * inv;
        node.el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) rotateX(${rx.toFixed(2)}deg)`;
        node.el.style.opacity = String((0.35 + 0.65 * settle).toFixed(3));
      }
    }

    // Variant 2 & Variant 3: Workflow rows + icons float & settle cleanly per row
    workflowRows.forEach((row, idx) => {
      const rect = row.getBoundingClientRect();
      const settle = clamp01((vh * 0.96 - rect.top) / (vh * 0.34));
      const inv = 1 - settle;

      const icon = row.querySelector('.workflow-icon-badge');
      const title = row.querySelector('.workflow-title');
      const desc = row.querySelector('.workflow-desc');
      const num = row.querySelector('.workflow-num');

      const dir = idx % 2 === 0 ? -1 : 1;

      if (num) {
        const sc = 0.78 + 0.22 * settle;
        num.style.transform = `translate3d(${(dir * 28 * inv).toFixed(2)}px, ${(24 * inv).toFixed(2)}px, 0) scale(${sc.toFixed(3)})`;
      }
      if (icon) {
        const rot = dir * 28 * inv;
        const sc = 0.75 + 0.25 * settle;
        icon.style.transform = `translate3d(${(dir * 22 * inv).toFixed(2)}px, ${(-18 * inv).toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      }
      if (title) {
        const sc = 0.92 + 0.08 * settle;
        title.style.transform = `translate3d(${(dir * -14 * inv).toFixed(2)}px, ${(18 * inv).toFixed(2)}px, 0) scale(${sc.toFixed(3)})`;
      }
      if (desc) {
        desc.style.transform = `translate3d(0, ${(22 * inv).toFixed(2)}px, 0)`;
      }
    });
  }

  if (reducedMotion) return;

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(() => {
        updateTransforms();
        ticking = false;
      });
    }
  };

  updateTransforms();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
}
