// Canvas2D Recreation of 21st.dev "Vignette Bloom" Mosaic / ASCII Effect
// Loads the left-facing human portrait toward light (/assets/images/hero-toward-light.jpg)
// and applies the multi-stage Canvas2D mosaic, wave animation, bloom, and vignette pipeline.

export const VIGNETTE_BLOOM_PARAMS = {
  renderMode: 'mosaic',
  bgMode: 'solid',
  bgBlur: 12,
  bgOpacity: 90,
  cellSize: 6,
  coverage: 100,
  invert: false,
  styleBlend: 'source-over',
  charSet: 'standard',
  customChars: '',
  brightness: 3,
  contrast: 105,
  edgeEmphasis: 0,
  density: 0,
  toneCurve: [
    { x: 0, y: 0 },
    { x: 1, y: 1 }
  ],
  tint: '#3ca6ff',
  tintOpacity: 0,
  overlayBlend: 'multiply',
  saturation: 100,
  grayscale: 0,
  blurType: 'off',
  blurAmount: 35,
  blurAngle: 0,
  directionalBothSides: false,
  tiltFocus: 35,
  tiltPosition: 50,
  tiltFeather: 15,
  lensFocus: 40,
  blurCenterX: 50,
  blurCenterY: 50,
  progressivePosition: 55,
  progressiveReverse: false,
  pfx: {
    vignette: { enabled: true, intensity: 38 },
    scanLines: { enabled: false, intensity: 40 },
    chromatic: { enabled: false, intensity: 15 },
    bloom: { enabled: true, intensity: 25 },
    filmGrain: { enabled: false, intensity: 30 },
    glitch: { enabled: false, intensity: 20 },
    pixelate: { enabled: false, intensity: 15 },
    halftone: { enabled: false, intensity: 20 },
    filmDust: { enabled: false, intensity: 20 }
  },
  animated: true,
  animStyle: 'wave',
  animSpeed: { enabled: true, intensity: 100 },
  animIntensity: { enabled: true, intensity: 60 },
  lights: { enabled: false, points: [] },
  mask: {
    enabled: false,
    tool: 'freehand',
    brushSize: 30,
    showOverlay: false,
    invert: false,
    dataUrl: null,
    shapes: []
  }
};

const CHAR_SETS = {
  standard: ' .:-=+*#%@',
  minimal: ' .:*#',
  dense: ' .,:;ox%#@'
};

function evalToneCurve(v, pts) {
  if (!pts || pts.length < 2) return v;
  const t = v / 255;
  const p0 = pts[0];
  const p1 = pts[pts.length - 1];
  const out = p0.y + ((t - p0.x) / Math.max(0.0001, p1.x - p0.x)) * (p1.y - p0.y);
  return Math.max(0, Math.min(255, out * 255));
}

function adjustPixel(r, g, b, params) {
  const br = (params.brightness || 0) * 2.55;
  const ct = (params.contrast ?? 100) / 100;
  const sat = (params.saturation ?? 100) / 100;
  const gs = (params.grayscale || 0) / 100;

  let nr = (r + br - 128) * ct + 128;
  let ng = (g + br - 128) * ct + 128;
  let nb = (b + br - 128) * ct + 128;

  const luma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
  nr = luma + (nr - luma) * sat;
  ng = luma + (ng - luma) * sat;
  nb = luma + (nb - luma) * sat;

  if (gs > 0) {
    nr = nr * (1 - gs) + luma * gs;
    ng = ng * (1 - gs) + luma * gs;
    nb = nb * (1 - gs) + luma * gs;
  }

  nr = evalToneCurve(nr, params.toneCurve);
  ng = evalToneCurve(ng, params.toneCurve);
  nb = evalToneCurve(nb, params.toneCurve);

  if (params.invert) {
    nr = 255 - nr;
    ng = 255 - ng;
    nb = 255 - nb;
  }

  return [
    Math.max(0, Math.min(255, Math.round(nr))),
    Math.max(0, Math.min(255, Math.round(ng))),
    Math.max(0, Math.min(255, Math.round(nb)))
  ];
}

function drawCellShape(ctx, mode, cx, cy, cellSize, r, g, b, lumNorm, charRamp, phase) {
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.strokeStyle = `rgb(${r},${g},${b})`;
  const half = cellSize * 0.5;

  if (mode === 'mosaic' || mode === 'dots' || mode === 'bubbles' || mode === 'rings') {
    const rad = Math.max(1.1, (cellSize * 0.46) * (0.45 + 0.55 * Math.pow(lumNorm, 0.7)));
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    if (mode === 'rings') {
      ctx.lineWidth = Math.max(1.2, cellSize * 0.14);
      ctx.stroke();
    } else {
      ctx.fill();
    }
    return;
  }

  if (mode === 'pixel' || mode === 'voxel' || mode === 'lego' || mode === 'disco' || mode === 'dither') {
    const sz = mode === 'dither' ? cellSize * (0.35 + 0.6 * lumNorm) : cellSize * 0.88;
    ctx.fillRect(cx - sz / 2, cy - sz / 2, sz, sz);
    return;
  }

  if (mode === 'diamond') {
    const d = cellSize * (0.35 + 0.35 * lumNorm);
    ctx.beginPath();
    ctx.moveTo(cx, cy - d);
    ctx.lineTo(cx + d, cy);
    ctx.lineTo(cx, cy + d);
    ctx.lineTo(cx - d, cy);
    ctx.closePath();
    ctx.fill();
    return;
  }

  if (mode === 'cross') {
    const d = cellSize * 0.36;
    ctx.lineWidth = Math.max(1.2, cellSize * 0.15);
    ctx.beginPath();
    ctx.moveTo(cx - d, cy);
    ctx.lineTo(cx + d, cy);
    ctx.moveTo(cx, cy - d);
    ctx.lineTo(cx, cy + d);
    ctx.stroke();
    return;
  }

  if (mode === 'lines' || mode === 'diagonal' || mode === 'hatch' || mode === 'contour') {
    ctx.lineWidth = Math.max(1.1, cellSize * (0.1 + 0.25 * lumNorm));
    ctx.beginPath();
    ctx.moveTo(cx - half * 0.7, cy + half * 0.5);
    ctx.lineTo(cx + half * 0.7, cy - half * 0.5);
    if (mode === 'hatch' && lumNorm > 0.55) {
      ctx.moveTo(cx - half * 0.7, cy - half * 0.5);
      ctx.lineTo(cx + half * 0.7, cy + half * 0.5);
    }
    ctx.stroke();
    return;
  }

  if (mode === 'triangles') {
    const d = cellSize * 0.45;
    ctx.beginPath();
    ctx.moveTo(cx, cy - d);
    ctx.lineTo(cx + d, cy + d);
    ctx.lineTo(cx - d, cy + d);
    ctx.closePath();
    ctx.fill();
    return;
  }

  const ramp = mode === 'hexdump' ? '0123456789ABCDEF' : charRamp;
  const idx = Math.min(ramp.length - 1, Math.max(0, Math.floor(lumNorm * (ramp.length - 1))));
  const ch = mode === 'matrix'
    ? String.fromCharCode(0x30A0 + Math.floor((lumNorm * 64 + phase * 10) % 64))
    : ramp[idx];
  ctx.font = `bold ${Math.round(cellSize * 0.9)}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, cx, cy);
}

export function initVignetteBloomHero(canvasId = 'hero-vignette-bloom', userOverrides = {}) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return null;

  const params = {
    ...VIGNETTE_BLOOM_PARAMS,
    ...userOverrides,
    pfx: { ...VIGNETTE_BLOOM_PARAMS.pfx, ...(userOverrides.pfx || {}) }
  };

  const w = 576;
  const h = 324;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Solid base while portrait image decodes
  ctx.fillStyle = '#090b09';
  ctx.fillRect(0, 0, w, h);

  let rafId = null;
  let disposed = false;

  const img = new Image();
  img.src = '/assets/images/hero-toward-light.jpg';

  img.onload = () => {
    if (disposed) return;

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const srcCtx = srcCanvas.getContext('2d');
    srcCtx.drawImage(img, 0, 0, w, h);
    const srcPixels = srcCtx.getImageData(0, 0, w, h).data;

    const gridCanvas = document.createElement('canvas');
    gridCanvas.width = w;
    gridCanvas.height = h;
    const gridCtx = gridCanvas.getContext('2d');

    const bloomCanvas = document.createElement('canvas');
    bloomCanvas.width = Math.max(32, Math.floor(w / 4));
    bloomCanvas.height = Math.max(32, Math.floor(h / 4));
    const bloomCtx = bloomCanvas.getContext('2d');

    const cellSize = Math.max(4, Number(params.cellSize || 6));
    const cols = Math.ceil(w / cellSize);
    const rows = Math.ceil(h / cellSize);
    const ramp = params.customChars || CHAR_SETS[params.charSet] || CHAR_SETS.standard;

    const cells = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        let sr = 0;
        let sg = 0;
        let sb = 0;
        let count = 0;
        const x0 = col * cellSize;
        const y0 = row * cellSize;
        const x1 = Math.min(w, x0 + cellSize);
        const y1 = Math.min(h, y0 + cellSize);

        for (let y = y0; y < y1; y += 2) {
          for (let x = x0; x < x1; x += 2) {
            const i = (y * w + x) * 4;
            sr += srcPixels[i];
            sg += srcPixels[i + 1];
            sb += srcPixels[i + 2];
            count++;
          }
        }
        if (!count) continue;
        const [ar, ag, ab] = adjustPixel(sr / count, sg / count, sb / count, params);
        const lum = (0.2126 * ar + 0.7152 * ag + 0.0722 * ab) / 255;
        cells.push({
          col,
          row,
          cx: x0 + cellSize * 0.5,
          cy: y0 + cellSize * 0.5,
          r: ar,
          g: ag,
          b: ab,
          lum
        });
      }
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animEnabled = Boolean(params.animated) && !reducedMotion;
    const speedNorm = params.animSpeed?.enabled ? (params.animSpeed.intensity / 100) : 1;
    const ampNorm = params.animIntensity?.enabled ? (params.animIntensity.intensity / 100) : 0.6;
    let startTs = null;

    function renderFrame(ts) {
      if (disposed) return;
      if (!startTs) startTs = ts;
      const t = ((ts - startTs) * 0.001) * (1.15 * speedNorm);

      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (params.bgOpacity ?? 90) / 100));
      if (params.bgMode === 'solid') {
        ctx.fillStyle = '#080a08';
        ctx.fillRect(0, 0, w, h);
      } else if (params.bgMode === 'photo' || params.bgMode === 'blur') {
        if (params.bgMode === 'blur') ctx.filter = `blur(${params.bgBlur || 12}px)`;
        ctx.drawImage(srcCanvas, 0, 0, w, h);
      }
      ctx.restore();

      // Base image softly under mosaic for crisp facial continuity
      ctx.save();
      ctx.globalAlpha = 0.36;
      ctx.drawImage(srcCanvas, 0, 0, w, h);
      ctx.restore();

      // Animated Mosaic cells
      gridCtx.clearRect(0, 0, w, h);
      gridCtx.globalCompositeOperation = params.styleBlend || 'source-over';
      const covThreshold = (params.coverage ?? 100) / 100;

      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        if (((c.col * 37 + c.row * 17) % 100) / 100 > covThreshold) continue;

        let mod = 0;
        if (animEnabled) {
          if (params.animStyle === 'wave') {
            mod = Math.sin(c.col * 0.22 - t * 2.2 + c.row * 0.14) * 0.16 * ampNorm;
          } else if (params.animStyle === 'pulse') {
            mod = Math.sin(t * 2.0) * 0.12 * ampNorm;
          } else {
            mod = Math.sin((c.col + c.row) * 0.35 + t * 2.4) * 0.12 * ampNorm;
          }
        }

        const lumAnim = Math.max(0.04, Math.min(1, c.lum + mod));
        const gain = 1 + mod * 0.5;
        const rr = Math.max(0, Math.min(255, Math.round(c.r * gain)));
        const gg = Math.max(0, Math.min(255, Math.round(c.g * gain)));
        const bb = Math.max(0, Math.min(255, Math.round(c.b * gain)));

        gridCtx.save();
        gridCtx.globalAlpha = 0.22 + 0.78 * lumAnim;
        drawCellShape(gridCtx, params.renderMode, c.cx, c.cy, cellSize, rr, gg, bb, lumAnim, ramp, t);
        gridCtx.restore();
      }

      ctx.drawImage(gridCanvas, 0, 0);

      if ((params.tintOpacity || 0) > 0) {
        ctx.save();
        ctx.globalAlpha = params.tintOpacity / 100;
        ctx.globalCompositeOperation = params.overlayBlend || 'multiply';
        ctx.fillStyle = params.tint;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      if (params.pfx?.bloom?.enabled) {
        const bInt = Math.max(0, Math.min(1, (params.pfx.bloom.intensity || 25) / 100));
        bloomCtx.clearRect(0, 0, bloomCanvas.width, bloomCanvas.height);
        bloomCtx.filter = 'blur(8px) brightness(1.3)';
        bloomCtx.drawImage(gridCanvas, 0, 0, bloomCanvas.width, bloomCanvas.height);
        bloomCtx.filter = 'none';

        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = bInt * 1.25;
        ctx.drawImage(bloomCanvas, 0, 0, w, h);
        ctx.restore();
      }

      if (params.pfx?.vignette?.enabled) {
        const vInt = Math.max(0, Math.min(1, (params.pfx.vignette.intensity || 38) / 100));
        const vGrad = ctx.createRadialGradient(w * 0.44, h * 0.44, w * 0.18, w * 0.5, h * 0.5, w * 0.72);
        vGrad.addColorStop(0, 'rgba(0,0,0,0)');
        vGrad.addColorStop(0.6, `rgba(7, 8, 7, ${vInt * 0.42})`);
        vGrad.addColorStop(1, `rgba(6, 7, 6, ${Math.min(0.88, vInt * 2.05)})`);
        ctx.fillStyle = vGrad;
        ctx.fillRect(0, 0, w, h);
      }

      if (animEnabled) {
        rafId = requestAnimationFrame(renderFrame);
      }
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  return () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
  };
}
