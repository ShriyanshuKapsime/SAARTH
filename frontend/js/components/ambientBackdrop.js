/**
 * SAARTH Interactive Ambient Stage
 * 1. Minimalist Topographic Contour Backdrop with gentle scroll parallax.
 * 2. Independent 3D Stationery Physics Engine (Books, Textbooks, Pencils, Pens, Notebooks, Nibs):
 *    - Stratified initial distribution all across the viewport (lower density on Landing Hero, fuller on normal pages)
 *    - Independent motion (zero connecting web lines) + soft mutual repulsion so items never clump together
 *    - Pointer/touch orbital gravity halo + fast-swipe wake breeze + gentle tap impulse
 *    - Smooth scroll-responsive 3D parallax + damped angular tumbling + perspective tilt
 *    - Offscreen 3D-shaded sprite blitting with zero per-frame allocations
 */

const MAX_DPR = 2;
const TAU = Math.PI * 2;
const SPRITE_PX = 144;
const SHAPE_TYPES = 6; // openBook, closedBook, pencil, fountainPen, notebook, nib

const DEPTH_BIAS = 1.35;
const POINTER_RANGE = 270;
const ORBIT_EQ_RADIUS = 105; // Items swirl cleanly around pointer instead of collapsing to 1 point
const POINTER_GRAVITY = 420;
const POINTER_WAKE_GAIN = 0.24;
const REPULSE_RANGE_MULT = 0.92;
const REPULSE_FORCE = 520;
const LINEAR_DRAG = 0.042;
const ANGULAR_DRAG = 0.055;
const REFERENCE_FPS = 60;
const MAX_DELTA = 0.045;
const MAX_SPEED = 560;

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function createRandom(seed) {
  let state = seed % 2147483647 || 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
}

/**
 * Pre-renders crisp 3D-shaded stationery sprites onto offscreen 144x144 canvases once.
 */
function buildStationerySprites() {
  const sprites = [];
  const half = SPRITE_PX / 2;

  for (let type = 0; type < SHAPE_TYPES; type++) {
    const c = document.createElement('canvas');
    c.width = SPRITE_PX;
    c.height = SPRITE_PX;
    const ctx = c.getContext('2d');
    if (!ctx) {
      sprites.push(c);
      continue;
    }

    ctx.save();
    ctx.translate(half, half);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = 'rgba(71, 45, 48, 0.25)';
    ctx.shadowBlur = 9;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 5;

    if (type === 0) {
      // 0: 3D Open Hardcover Book
      ctx.fillStyle = '#723d46';
      ctx.strokeStyle = '#472d30';
      ctx.lineWidth = 2;
      ctx.beginPath();
      roundRectPath(ctx, -48, -28, 96, 58, 4);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      const pgGradL = ctx.createLinearGradient(-44, 0, 0, 0);
      pgGradL.addColorStop(0, '#fff7e6');
      pgGradL.addColorStop(1, '#ecd2a2');
      ctx.fillStyle = pgGradL;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.bezierCurveTo(-15, -30, -32, -28, -44, -23);
      ctx.lineTo(-44, 24);
      ctx.bezierCurveTo(-32, 19, -15, 19, 0, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const pgGradR = ctx.createLinearGradient(0, 0, 44, 0);
      pgGradR.addColorStop(0, '#ecd2a2');
      pgGradR.addColorStop(1, '#fff7e6');
      ctx.fillStyle = pgGradR;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.bezierCurveTo(15, -30, 32, -28, 44, -23);
      ctx.lineTo(44, 24);
      ctx.bezierCurveTo(32, 19, 15, 19, 0, 26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(71, 45, 48, 0.35)';
      ctx.lineWidth = 1.2;
      for (const y of [-12, -4, 4, 12]) {
        ctx.beginPath();
        ctx.moveTo(-36, y);
        ctx.quadraticCurveTo(-20, y - 2, -7, y + 1);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(7, y + 1);
        ctx.quadraticCurveTo(20, y - 2, 36, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#e26d5c';
      ctx.beginPath();
      ctx.moveTo(16, 22);
      ctx.lineTo(16, 40);
      ctx.lineTo(21, 35);
      ctx.lineTo(26, 40);
      ctx.lineTo(26, 21);
      ctx.closePath();
      ctx.fill();
    } else if (type === 1) {
      // 1: 3D Closed Textbook with Beveled Spine
      ctx.fillStyle = '#723d46';
      ctx.strokeStyle = '#472d30';
      ctx.lineWidth = 2;
      ctx.beginPath();
      roundRectPath(ctx, -30, -38, 60, 76, 5);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#fff3da';
      ctx.beginPath();
      roundRectPath(ctx, -22, -32, 48, 64, 3);
      ctx.fill();
      const covGrad = ctx.createLinearGradient(-30, -38, 22, 30);
      covGrad.addColorStop(0, '#874954');
      covGrad.addColorStop(1, '#5e3038');
      ctx.fillStyle = covGrad;
      ctx.beginPath();
      roundRectPath(ctx, -30, -38, 52, 68, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#c9cba3';
      ctx.beginPath();
      roundRectPath(ctx, -17, -22, 28, 12, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 225, 168, 0.35)';
      ctx.beginPath();
      ctx.moveTo(-24, -34);
      ctx.lineTo(-24, 26);
      ctx.stroke();
    } else if (type === 2) {
      // 2: 3D Hexagonal Pencil
      ctx.rotate(-0.45);
      const bodyGrad = ctx.createLinearGradient(0, -7, 0, 7);
      bodyGrad.addColorStop(0, '#f08a7a');
      bodyGrad.addColorStop(0.5, '#e26d5c');
      bodyGrad.addColorStop(1, '#a94436');
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = '#472d30';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      roundRectPath(ctx, -40, -6.5, 68, 13, 2);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#723d46';
      ctx.beginPath();
      roundRectPath(ctx, -48, -6, 10, 12, 3);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffe1a8';
      ctx.fillRect(-40, -6.5, 8, 13);
      ctx.strokeRect(-40, -6.5, 8, 13);

      ctx.fillStyle = '#f5d29c';
      ctx.beginPath();
      ctx.moveTo(28, -6.5);
      ctx.lineTo(48, 0);
      ctx.lineTo(28, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#472d30';
      ctx.beginPath();
      ctx.moveTo(41, -2.3);
      ctx.lineTo(48, 0);
      ctx.lineTo(41, 2.3);
      ctx.closePath();
      ctx.fill();
    } else if (type === 3) {
      // 3: Classic Fountain Pen with Gold Nib
      ctx.rotate(-0.62);
      const penGrad = ctx.createLinearGradient(0, -7, 0, 7);
      penGrad.addColorStop(0, '#6a4448');
      penGrad.addColorStop(0.45, '#472d30');
      penGrad.addColorStop(1, '#2d1b1d');
      ctx.fillStyle = penGrad;
      ctx.strokeStyle = '#2d1b1d';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      roundRectPath(ctx, -42, -6.5, 64, 13, 6);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#ffe1a8';
      ctx.fillRect(15, -6.8, 6, 13.6);
      ctx.fillStyle = '#f5cd87';
      ctx.strokeStyle = '#472d30';
      ctx.beginPath();
      ctx.moveTo(21, -5.5);
      ctx.quadraticCurveTo(36, -5, 48, 0);
      ctx.quadraticCurveTo(36, 5, 21, 5.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(31, 0);
      ctx.lineTo(47, 0);
      ctx.stroke();
    } else if (type === 4) {
      // 4: 3D Spiral Pocket Notebook
      ctx.fillStyle = '#c9cba3';
      ctx.strokeStyle = '#472d30';
      ctx.lineWidth = 2;
      ctx.beginPath();
      roundRectPath(ctx, -28, -36, 56, 72, 5);
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#fff8eb';
      ctx.beginPath();
      roundRectPath(ctx, -20, -30, 44, 60, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(71, 45, 48, 0.32)';
      ctx.lineWidth = 1.2;
      for (const y of [-18, -8, 2, 12, 22]) {
        ctx.beginPath();
        ctx.moveTo(-14, y);
        ctx.lineTo(17, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#723d46';
      for (const y of [-22, -7, 8, 23]) {
        ctx.beginPath();
        roundRectPath(ctx, -32, y - 2, 9, 4, 2);
        ctx.fill();
      }
    } else {
      // 5: Editorial Drafting Nib
      ctx.fillStyle = '#ffe1a8';
      ctx.strokeStyle = '#472d30';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(22, 6);
      ctx.lineTo(12, 32);
      ctx.lineTo(-12, 32);
      ctx.lineTo(-22, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.moveTo(0, -34);
      ctx.lineTo(0, 4);
      ctx.stroke();
      ctx.fillStyle = '#e26d5c';
      ctx.beginPath();
      ctx.arc(0, 7, 4, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
    sprites.push(c);
  }
  return sprites;
}

export function initAmbientBackdrop() {
  if (typeof document === 'undefined' || document.getElementById('saarth-ambient-stage')) return;

  const isPortal = Boolean(document.querySelector('.portal-layout'));
  const isLanding = Boolean(document.querySelector('.journey-canvas'));

  const stage = document.createElement('div');
  stage.id = 'saarth-ambient-stage';
  stage.className = `saarth-ambient-stage ${isPortal ? 'is-portal' : 'is-public'}`;
  stage.setAttribute('aria-hidden', 'true');
  stage.setAttribute('data-no-site-translate', 'true');

  stage.innerHTML = `
    <svg id="saarth-topo-svg" class="saarth-topo-svg" viewBox="0 0 1440 960" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g fill="none" stroke="#723d46" stroke-linecap="round">
        <path d="M-90 190 C 80 170, 165 75, 315 55 C 460 35, 550 135, 680 85" stroke-width="1.35"/>
        <path d="M-100 245 C 95 225, 205 120, 365 98 C 500 80, 595 170, 745 110" stroke-width="1.15"/>
        <path d="M-75 308 C 130 282, 245 168, 415 148 C 545 132, 640 205, 795 145" stroke-width="1"/>
        <path d="M-50 135 C 55 118, 130 45, 250 22" stroke-width="1" stroke-dasharray="5 6"/>
        <path d="M 190 470 C 370 390, 560 540, 740 450 C 905 365, 1080 480, 1260 395" stroke-width="1"/>
        <path d="M 135 535 C 345 450, 555 605, 760 510 C 940 425, 1135 545, 1335 455" stroke-width="0.9" stroke-dasharray="6 7"/>
        <path d="M-95 660 C 55 615, 205 695, 300 795 C 365 865, 455 910, 555 955" stroke-width="1.3"/>
        <path d="M-85 720 C 65 680, 195 750, 270 840 C 325 905, 395 945, 470 975" stroke-width="1.1"/>
        <path d="M-70 785 C 45 755, 145 810, 205 885" stroke-width="0.95" stroke-dasharray="4 7"/>
        <path d="M1010 70 C 1155 30, 1330 82, 1505 215" stroke-width="1.25"/>
        <path d="M940 132 C 1120 82, 1315 148, 1520 310" stroke-width="1.1"/>
        <path d="M880 200 C 1085 145, 1290 220, 1530 405" stroke-width="0.95" stroke-dasharray="6 6"/>
        <path d="M1045 585 C 1185 520, 1355 552, 1505 665" stroke-width="1.3"/>
        <path d="M980 658 C 1155 578, 1345 615, 1515 755" stroke-width="1.1"/>
        <path d="M920 735 C 1120 645, 1325 690, 1520 845" stroke-width="0.95"/>
        <path d="M1125 668 C 1235 615, 1360 640, 1475 735" stroke-width="0.9" stroke-dasharray="4 6"/>
      </g>
    </svg>
    <canvas id="saarth-gravity-canvas" class="saarth-gravity-canvas"></canvas>
  `;

  document.body.prepend(stage);

  const canvas = document.getElementById('saarth-gravity-canvas');
  const topoSvg = document.getElementById('saarth-topo-svg');
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;

  const prefersReduced = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const sprites = buildStationerySprites();

  // Fewer, cleaner models on Landing Page; richer independent set across normal/portal pages
  const desktopBase = isLanding ? 11 : 22;
  const MAX_ITEMS = 24;
  const posX = new Float32Array(MAX_ITEMS);
  const posY = new Float32Array(MAX_ITEMS);
  const velX = new Float32Array(MAX_ITEMS);
  const velY = new Float32Array(MAX_ITEMS);
  const driftX = new Float32Array(MAX_ITEMS);
  const driftY = new Float32Array(MAX_ITEMS);
  const depth = new Float32Array(MAX_ITEMS);
  const sizePx = new Float32Array(MAX_ITEMS);
  const rot = new Float32Array(MAX_ITEMS);
  const rotVel = new Float32Array(MAX_ITEMS);
  const baseRotVel = new Float32Array(MAX_ITEMS);
  const phase = new Float32Array(MAX_ITEMS);
  const tiltRate = new Float32Array(MAX_ITEMS);
  const seedNormX = new Float32Array(MAX_ITEMS);
  const seedNormY = new Float32Array(MAX_ITEMS);
  const shapeIdx = new Uint8Array(MAX_ITEMS);

  const rand = createRandom(738192);
  // Stratified grid cells so models start evenly distributed all over screen independently
  const cols = isLanding ? 4 : 5;
  const rows = isLanding ? 3 : 5;
  for (let i = 0; i < MAX_ITEMS; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols) % rows;
    seedNormX[i] = clamp((col + 0.18 + rand() * 0.64) / cols, 0.05, 0.95);
    seedNormY[i] = clamp((row + 0.18 + rand() * 0.64) / rows, 0.05, 0.95);
    const z = rand() ** DEPTH_BIAS;
    depth[i] = z;
    sizePx[i] = (isLanding ? 34 : 30) + z * (isLanding ? 32 : 28);
    shapeIdx[i] = i % SHAPE_TYPES;
    rot[i] = (rand() - 0.5) * 1.1;
    baseRotVel[i] = (rand() - 0.5) * 0.22;
    rotVel[i] = baseRotVel[i];
    phase[i] = rand() * TAU;
    tiltRate[i] = 0.65 + rand() * 0.55;
    const ang = rand() * TAU;
    const mag = 10 + z * 14;
    driftX[i] = Math.cos(ang) * mag;
    driftY[i] = Math.sin(ang) * mag;
  }

  let width = 1;
  let height = 1;
  let activeCount = 0;
  let seeded = false;
  let pointerX = 0;
  let pointerY = 0;
  let pointerVx = 0;
  let pointerVy = 0;
  let pointerActive = false;
  let lastPointerMoveAt = 0;
  let lastScrollY = window.scrollY || 0;
  let scrollVelocity = 0;
  let rafId = 0;
  let running = false;
  let lastFrameAt = performance.now();

  const effectiveCount = () => (width < 640 ? Math.max(6, Math.round(desktopBase * 0.6)) : desktopBase);

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const prevW = width;
    const prevH = height;
    width = Math.max(1, rect.width || window.innerWidth);
    height = Math.max(1, rect.height || window.innerHeight);
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const next = effectiveCount();
    if (!seeded || next !== activeCount) {
      for (let i = 0; i < next; i++) {
        posX[i] = seedNormX[i] * width;
        posY[i] = seedNormY[i] * height;
        velX[i] = 0;
        velY[i] = 0;
      }
      activeCount = next;
      seeded = true;
    } else {
      const sx = width / prevW;
      const sy = height / prevH;
      for (let i = 0; i < activeCount; i++) {
        posX[i] *= sx;
        posY[i] *= sy;
      }
    }
  }

  function step(delta) {
    const linDamp = (1 - LINEAR_DRAG) ** (delta * REFERENCE_FPS);
    const angDamp = (1 - ANGULAR_DRAG) ** (delta * REFERENCE_FPS);
    const sBoost = scrollVelocity * delta * 0.9;
    scrollVelocity *= 0.85 ** (delta * REFERENCE_FPS);
    pointerVx *= 0.84 ** (delta * REFERENCE_FPS);
    pointerVy *= 0.84 ** (delta * REFERENCE_FPS);

    // 1. Pairwise soft elastic separation so independent models never clump together
    for (let i = 0; i < activeCount; i++) {
      for (let j = i + 1; j < activeCount; j++) {
        const dx = posX[i] - posX[j];
        const dy = posY[i] - posY[j];
        const minDist = (sizePx[i] + sizePx[j]) * REPULSE_RANGE_MULT;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.5 && d2 < minDist * minDist) {
          const d = Math.sqrt(d2);
          const overlap = (minDist - d) / minDist;
          const push = overlap * REPULSE_FORCE * delta;
          const nx = dx / d;
          const ny = dy / d;
          velX[i] += nx * push;
          velY[i] += ny * push;
          velX[j] -= nx * push;
          velY[j] -= ny * push;
        }
      }
    }

    // 2. Integrate pointer orbital gravity + wake + scroll 3D parallax + ambient drift
    for (let i = 0; i < activeCount; i++) {
      const z = depth[i];
      let ax = 0;
      let ay = 0;

      if (pointerActive) {
        const reach = POINTER_RANGE * (0.68 + z * 0.65);
        const dx = pointerX - posX[i];
        const dy = pointerY - posY[i];
        const d2 = dx * dx + dy * dy;
        if (d2 > 1 && d2 < reach * reach) {
          const dist = Math.sqrt(d2);
          const fade = 1 - dist / reach;
          const nx = dx / dist;
          const ny = dy / dist;
          const pull = 0.45 + z * 0.95;

          // Equilibrium orbital band: gentle inward gravity outside 105px, soft outward cushion inside 75px
          const radialSign = dist > ORBIT_EQ_RADIUS ? 1 : -((ORBIT_EQ_RADIUS - dist) / ORBIT_EQ_RADIUS) * 1.4;
          const radialMag = radialSign * POINTER_GRAVITY * pull * fade;
          const swirlMag = POINTER_GRAVITY * 0.72 * pull * fade;

          ax += nx * radialMag - ny * swirlMag + pointerVx * POINTER_WAKE_GAIN * fade * pull;
          ay += ny * radialMag + nx * swirlMag + pointerVy * POINTER_WAKE_GAIN * fade * pull;

          rotVel[i] += swirlMag * 0.00045 * delta * (0.5 + z);
        }
      }

      let vx = (velX[i] + ax * delta) * linDamp;
      let vy = (velY[i] + ay * delta) * linDamp;
      const spSq = vx * vx + vy * vy;
      if (spSq > MAX_SPEED * MAX_SPEED) {
        const sc = MAX_SPEED / Math.sqrt(spSq);
        vx *= sc;
        vy *= sc;
      }
      velX[i] = vx;
      velY[i] = vy;

      posX[i] += (vx + driftX[i]) * delta;
      posY[i] += (vy + driftY[i]) * delta - sBoost * (0.25 + z * 1.25);

      // Damped angular velocity settles back to each model's calm independent tumble
      rotVel[i] = baseRotVel[i] + (rotVel[i] - baseRotVel[i]) * angDamp;
      rot[i] += (rotVel[i] - sBoost * (0.0005 * (i % 2 === 0 ? 1 : -1))) * delta;

      const pad = 44;
      if (posX[i] < -pad) posX[i] += width + pad * 2;
      else if (posX[i] > width + pad) posX[i] -= width + pad * 2;
      if (posY[i] < -pad) posY[i] += height + pad * 2;
      else if (posY[i] > height + pad) posY[i] -= height + pad * 2;
    }
  }

  function draw(now) {
    ctx.clearRect(0, 0, width, height);

    // Independent 3D models only — no connecting lines between elements
    const t = now / 1000;
    const minAlpha = isPortal ? 0.16 : 0.25;
    const gainAlpha = isPortal ? 0.2 : 0.27;

    for (let i = 0; i < activeCount; i++) {
      const z = depth[i];
      const sprite = sprites[shapeIdx[i]];
      if (!sprite) continue;

      const wave = Math.sin(t * tiltRate[i] + phase[i]);
      const tiltX = 0.8 + 0.2 * Math.cos(t * tiltRate[i] * 0.9 + phase[i]);
      const tiltScale = 0.95 + 0.05 * wave;
      const s = sizePx[i] * tiltScale;
      const a = clamp(minAlpha + z * gainAlpha, 0.14, 0.56);

      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(posX[i], posY[i]);
      ctx.rotate(rot[i]);
      ctx.scale(tiltX, 1);
      ctx.drawImage(sprite, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function tick() {
    if (!running) return;
    const now = performance.now();
    const delta = Math.min((now - lastFrameAt) / 1000, MAX_DELTA);
    lastFrameAt = now;
    step(delta);
    draw(now);
    rafId = requestAnimationFrame(tick);
  }

  function syncRunning() {
    const visible = document.visibilityState === 'visible';
    const shouldRun = visible && !prefersReduced;
    if (shouldRun && !running) {
      running = true;
      lastFrameAt = performance.now();
      rafId = requestAnimationFrame(tick);
    } else if (!shouldRun && running) {
      running = false;
      cancelAnimationFrame(rafId);
      draw(performance.now());
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (prefersReduced) return;
    const now = performance.now();
    const dt = Math.max(8, now - lastPointerMoveAt);
    if (lastPointerMoveAt > 0 && pointerActive) {
      pointerVx = clamp(((e.clientX - pointerX) / dt) * 180, -320, 320);
      pointerVy = clamp(((e.clientY - pointerY) / dt) * 180, -320, 320);
    }
    lastPointerMoveAt = now;
    pointerX = e.clientX;
    pointerY = e.clientY;
    pointerActive = true;
  }, { passive: true });

  window.addEventListener('pointerdown', (e) => {
    if (prefersReduced) return;
    pointerX = e.clientX;
    pointerY = e.clientY;
    for (let i = 0; i < activeCount; i++) {
      const dx = posX[i] - e.clientX;
      const dy = posY[i] - e.clientY;
      const d = Math.hypot(dx, dy);
      if (d > 1 && d < 250) {
        const boost = (1 - d / 250) * (110 + depth[i] * 145);
        velX[i] += (dx / d) * boost * 0.72 - (dy / d) * boost * 0.68;
        velY[i] += (dy / d) * boost * 0.72 + (dx / d) * boost * 0.68;
        rotVel[i] += (rand() - 0.5) * 2.2;
      }
    }
  }, { passive: true });

  window.addEventListener('pointerleave', () => { pointerActive = false; });
  window.addEventListener('blur', () => { pointerActive = false; });

  window.addEventListener('scroll', () => {
    const sy = window.scrollY || 0;
    const dy = sy - lastScrollY;
    lastScrollY = sy;
    scrollVelocity = clamp(scrollVelocity + dy * 10, -680, 680);
    if (topoSvg && !prefersReduced) {
      const shift = Math.max(-55, Math.min(55, -sy * 0.038));
      topoSvg.style.transform = `translate3d(0, ${shift.toFixed(1)}px, 0) scale(1.06)`;
    }
  }, { passive: true });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      resize();
      if (!running) draw(performance.now());
    });
    ro.observe(stage);
  } else {
    window.addEventListener('resize', resize, { passive: true });
  }
  document.addEventListener('visibilitychange', syncRunning);

  resize();
  draw(performance.now());
  syncRunning();
}
