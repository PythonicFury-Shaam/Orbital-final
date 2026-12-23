const $ = (id) => document.getElementById(id);
const frameCount = 107;
const initialFrameIndex = 0;
const COLLISION_END_INDEX = 76; // frame-077.webp: last pure explosive debris frame
const EARTH_START_INDEX = 77;   // frame-078.webp: first pure wide Earth reveal frame
const BRIDGE_START = 0.61;
const BRIDGE_END = 0.79;
const frames = new Array(frameCount);
const framePromises = new Array(frameCount);
const failedFrames = new Set();
let loaded = 0;

const sequenceCanvas = $('sequence');
const sequenceCtx = sequenceCanvas.getContext('2d', { alpha: false, desynchronized: true });
const sweepLayerCanvas = document.createElement('canvas');
const sweepLayerCtx = sweepLayerCanvas.getContext('2d');
const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let prefersReducedMotion = reducedMotionQuery.matches;

let currentFrame = initialFrameIndex;
let currentProgress = 0;
let scrollDirection = 1;
let lastRenderKey = '';
const supportsImageBitmap = typeof createImageBitmap === 'function';

const captions = [
  [0, '01 / ORBITAL ENTRY'],
  [0.14, '02 / SATELLITE ACTIVITY'],
  [0.30, '03 / CONVERGENCE'],
  [0.49, '04 / IMPACT & BREAKUP'],
  [0.61, '05 / THROUGH THE DEBRIS FIELD'],
  [0.79, '06 / EARTH FROM ORBIT'],
  [0.92, '07 / ORBITAL, OPEN']
];

const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const isFrameReady = (img) => Boolean(img && ((img.width > 0 && img.height > 0) || (img.complete && img.naturalWidth > 0)));
const getFrameWidth = (img) => img.naturalWidth || img.width;
const getFrameHeight = (img) => img.naturalHeight || img.height;

// Deterministic pseudo-random streak field so forward and backward scrubbing stay physically identical
const sweepParticles = (() => {
  let seed = 419273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 120 }, () => ({
    x: rand() * 1.4 - 0.2,
    y: rand() * 1.2 - 0.1,
    angle: (rand() - 0.5) * 0.42 - 0.12,
    depth: 0.3 + rand() * 1.35,
    length: 0.05 + rand() * 0.22,
    width: 0.8 + rand() * 2.1,
    warmth: rand(),
    phase: rand()
  }));
})();

function getCoverRect(img, cw, ch, focalX = 0.5, focalY = 0.5) {
  const iw = getFrameWidth(img);
  const ih = getFrameHeight(img);
  const scale = Math.max(cw / iw, ch / ih);
  const w = iw * scale;
  const h = ih * scale;
  return {
    x: (cw - w) * focalX,
    y: (ch - h) * focalY,
    w,
    h
  };
}

function drawImageTransformed(ctx, img, cw, ch, scale, tx, ty, rot, alpha = 1, focalX = 0.5, focalY = 0.5) {
  if (!isFrameReady(img) || alpha <= 0.004) return;
  const rect = getCoverRect(img, cw, ch, focalX, focalY);
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(cw * 0.5 + tx, ch * 0.5 + ty);
  if (rot) ctx.rotate(rot);
  ctx.scale(scale, scale);
  ctx.drawImage(img, rect.x - cw * 0.5, rect.y - ch * 0.5, rect.w, rect.h);
  ctx.restore();
}

function ensureSweepLayerSize(cw, ch) {
  if (sweepLayerCanvas.width !== cw || sweepLayerCanvas.height !== ch) {
    sweepLayerCanvas.width = cw;
    sweepLayerCanvas.height = ch;
    sweepLayerCtx.imageSmoothingEnabled = true;
    sweepLayerCtx.imageSmoothingQuality = 'high';
  }
}

function drawFeatheredLayer(img, cw, ch, scale, tx, ty, rot, alpha, edgeProgress, reverseEdge) {
  if (!isFrameReady(img) || alpha <= 0.004) return;
  ensureSweepLayerSize(cw, ch);
  sweepLayerCtx.clearRect(0, 0, cw, ch);
  sweepLayerCtx.globalCompositeOperation = 'source-over';
  drawImageTransformed(sweepLayerCtx, img, cw, ch, scale, tx, ty, rot, 1);

  if (edgeProgress < 0.995) {
    const feather = cw * 0.34;
    const sweepCenter = reverseEdge
      ? cw * (1.18 - edgeProgress * 1.48)
      : cw * (0.95 - edgeProgress * 1.3);
    sweepLayerCtx.globalCompositeOperation = 'destination-in';
    const mask = reverseEdge
      ? sweepLayerCtx.createLinearGradient(sweepCenter - feather * 0.5, 0, sweepCenter + feather * 0.65, ch * 0.14)
      : sweepLayerCtx.createLinearGradient(sweepCenter - feather * 0.65, 0, sweepCenter + feather * 0.5, ch * 0.14);
    if (reverseEdge) {
      mask.addColorStop(0, 'rgba(255,255,255,0)');
      mask.addColorStop(0.55, 'rgba(255,255,255,0.65)');
      mask.addColorStop(1, 'rgba(255,255,255,1)');
    } else {
      mask.addColorStop(0, 'rgba(255,255,255,1)');
      mask.addColorStop(0.45, 'rgba(255,255,255,0.65)');
      mask.addColorStop(1, 'rgba(255,255,255,0)');
    }
    sweepLayerCtx.fillStyle = mask;
    sweepLayerCtx.fillRect(0, 0, cw, ch);
    sweepLayerCtx.globalCompositeOperation = 'source-over';
  }

  sequenceCtx.save();
  sequenceCtx.globalAlpha = clamp(alpha, 0, 1);
  sequenceCtx.drawImage(sweepLayerCanvas, 0, 0);
  sequenceCtx.restore();
}

function drawDirectionalEchoes(ctx, img, cw, ch, scale, tx, ty, rot, blurX, blurY, baseAlpha, steps = 4) {
  if (!isFrameReady(img) || baseAlpha <= 0.004) return;
  for (let i = steps; i >= 1; i--) {
    const f = i / steps;
    drawImageTransformed(
      ctx,
      img,
      cw,
      ch,
      scale + f * 0.045,
      tx + blurX * f,
      ty + blurY * f,
      rot,
      baseAlpha * (1 - f * 0.72) * 0.34
    );
  }
}

function drawOrbitalSweepAtmosphere(b, velocityBoost, cw, ch) {
  const intensity = Math.sin(Math.PI * b);
  if (intensity <= 0.005) return;

  const sweepX = cw * (1.15 - easeInOutCubic(b) * 1.32);
  const sweepY = ch * (0.46 + (b - 0.5) * 0.08);

  sequenceCtx.save();
  sequenceCtx.globalCompositeOperation = 'screen';

  const bandWidth = cw * (0.28 + intensity * 0.24);
  const ribbon = sequenceCtx.createLinearGradient(sweepX - bandWidth, sweepY - ch * 0.25, sweepX + bandWidth, sweepY + ch * 0.22);
  const warmAlpha = Math.max(0, 1 - b * 1.25) * intensity * 0.30;
  const coolAlpha = Math.max(0, b * 1.15 - 0.15) * intensity * 0.38;
  ribbon.addColorStop(0, 'rgba(0,0,0,0)');
  ribbon.addColorStop(0.32, `rgba(233,164,94,${warmAlpha.toFixed(3)})`);
  ribbon.addColorStop(0.55, `rgba(119,216,232,${(coolAlpha + intensity * 0.16).toFixed(3)})`);
  ribbon.addColorStop(1, 'rgba(0,0,0,0)');
  sequenceCtx.fillStyle = ribbon;
  sequenceCtx.fillRect(0, 0, cw, ch);

  const flareX = cw * (0.72 - b * 0.58);
  const flareY = ch * (0.49 - Math.sin(b * Math.PI) * 0.03);
  const flareRadius = Math.max(cw, ch) * (0.26 + intensity * 0.18);
  const flare = sequenceCtx.createRadialGradient(flareX, flareY, 0, flareX, flareY, flareRadius);
  flare.addColorStop(0, `rgba(220,242,255,${(intensity * 0.26).toFixed(3)})`);
  flare.addColorStop(0.36, `rgba(92,188,232,${(intensity * 0.14).toFixed(3)})`);
  flare.addColorStop(1, 'rgba(0,0,0,0)');
  sequenceCtx.fillStyle = flare;
  sequenceCtx.fillRect(0, 0, cw, ch);

  const travel = (b - 0.5) * 1.95;
  const speedScale = 1 + clamp(velocityBoost * 2.2, 0, 0.85);
  const cx = cw * 0.5;
  const cy = ch * 0.5;
  sequenceCtx.lineCap = 'round';

  for (let i = 0; i < sweepParticles.length; i++) {
    const p = sweepParticles[i];
    const radial = 0.28 + Math.pow(Math.abs(travel), 0.92) * p.depth * 0.85;
    const basePx = ((p.x - travel * p.depth * 1.15 + 2.4) % 1.4 - 0.2) * cw;
    const basePy = cy + ((p.y - 0.5) * ch) * (0.72 + radial * 0.55);
    const len = cw * p.length * intensity * p.depth * speedScale * 0.85;
    if (len < 3) continue;
    const dirX = Math.cos(p.angle);
    const dirY = Math.sin(p.angle) + ((basePy - cy) / Math.max(1, ch)) * 0.22;
    const x1 = basePx - dirX * len * 0.65;
    const y1 = basePy - dirY * len * 0.65;
    const x2 = basePx + dirX * len * 0.35;
    const y2 = basePy + dirY * len * 0.35;

    const fadeEdge = clamp(1 - Math.abs(basePx - cx) / (cw * 0.72), 0, 1);
    const alpha = intensity * (0.20 + 0.58 * fadeEdge) * (0.45 + 0.55 * (1 - Math.abs(p.phase - 0.5)));
    if (alpha <= 0.015) continue;

    const useWarm = p.warmth > b * 1.15;
    sequenceCtx.strokeStyle = useWarm
      ? `rgba(240,185,120,${alpha.toFixed(3)})`
      : `rgba(148,224,244,${alpha.toFixed(3)})`;
    sequenceCtx.lineWidth = Math.max(0.75, p.width * (cw / 1280) * (0.65 + intensity * 0.55));
    sequenceCtx.beginPath();
    sequenceCtx.moveTo(x1, y1);
    sequenceCtx.lineTo(x2, y2);
    sequenceCtx.stroke();
  }

  sequenceCtx.restore();
}

function drawSweepBridge(b, velocity, cw, ch) {
  const exitIdx = findNearestLoadedFrame(COLLISION_END_INDEX);
  const enterIdx = findNearestLoadedFrame(EARTH_START_INDEX);
  const exitImg = exitIdx >= 0 ? frames[exitIdx] : null;
  const enterImg = enterIdx >= 0 ? frames[enterIdx] : null;
  if (!exitImg && !enterImg) return;

  const bg = sequenceCtx.createRadialGradient(cw * 0.52, ch * 0.5, 0, cw * 0.52, ch * 0.5, Math.max(cw, ch) * 0.75);
  bg.addColorStop(0, '#0c2035');
  bg.addColorStop(0.55, '#050d1a');
  bg.addColorStop(1, '#02060e');
  sequenceCtx.fillStyle = bg;
  sequenceCtx.fillRect(0, 0, cw, ch);

  if (prefersReducedMotion) {
    const alpha = easeInOutCubic(b);
    if (exitImg) drawImageTransformed(sequenceCtx, exitImg, cw, ch, 1, 0, 0, 0, 1 - alpha);
    if (enterImg) drawImageTransformed(sequenceCtx, enterImg, cw, ch, 1, 0, 0, 0, alpha);
    return;
  }

  const velocityBoost = Math.abs(velocity);
  const sweepPeak = Math.sin(Math.PI * b);

  if (exitImg && b < 0.68) {
    const tExit = clamp(b / 0.68, 0, 1);
    const exitAccel = Math.pow(tExit, 1.65);
    const exitScale = 1.04 + Math.pow(tExit, 1.3) * 1.12;
    const exitTx = -cw * Math.pow(tExit, 1.8) * 1.08;
    const exitTy = -ch * Math.sin(tExit * Math.PI * 0.65) * 0.055;
    const exitRot = -0.092 * Math.pow(tExit, 1.25);
    const exitAlpha = tExit < 0.58 ? 1 : clamp(1 - (tExit - 0.58) / 0.42, 0, 1);
    const trailX = cw * (0.04 + 0.14 * exitAccel);
    const trailY = ch * 0.018 * exitAccel;

    drawDirectionalEchoes(sequenceCtx, exitImg, cw, ch, exitScale, exitTx, exitTy, exitRot, trailX, trailY, exitAlpha * sweepPeak, 5);
    drawFeatheredLayer(exitImg, cw, ch, exitScale, exitTx, exitTy, exitRot, exitAlpha, clamp((tExit - 0.15) / 0.85, 0, 1), false);
  }

  if (enterImg && b > 0.30) {
    const tEnter = clamp((b - 0.30) / 0.70, 0, 1);
    const settle = 1 - Math.pow(1 - tEnter, 2.55);
    const enterScale = 1.48 - settle * 0.43; // lands precisely at 1.05 to match Act 5 pull-back settle
    const enterTx = cw * (1 - settle) * 1.04;
    const enterTy = ch * Math.sin((1 - settle) * Math.PI * 0.5) * 0.048;
    const enterRot = (1 - settle) * 0.070;
    const enterAlpha = tEnter < 0.16 ? easeOutCubic(tEnter / 0.16) : 1;
    const trailX = -cw * (1 - settle) * 0.18;
    const trailY = -ch * (1 - settle) * 0.022;

    if (tEnter < 0.86) {
      drawDirectionalEchoes(sequenceCtx, enterImg, cw, ch, enterScale, enterTx, enterTy, enterRot, trailX, trailY, enterAlpha * (1 - tEnter) * 0.95, 4);
    }
    if (tEnter < 0.46) {
      drawFeatheredLayer(enterImg, cw, ch, enterScale, enterTx, enterTy, enterRot, enterAlpha, clamp(tEnter / 0.46, 0, 1), true);
    } else {
      drawImageTransformed(sequenceCtx, enterImg, cw, ch, enterScale, enterTx, enterTy, enterRot, enterAlpha);
    }
  }

  drawOrbitalSweepAtmosphere(b, velocityBoost, cw, ch);
}

function progressToTimeline(progress) {
  const p = clamp(progress, 0, 1);
  if (p <= BRIDGE_START) {
    const t = p / BRIDGE_START;
    return {
      mode: 'collision',
      localProgress: t,
      frameIndex: Math.round(t * COLLISION_END_INDEX)
    };
  }
  if (p < BRIDGE_END) {
    const b = (p - BRIDGE_START) / (BRIDGE_END - BRIDGE_START);
    return {
      mode: 'bridge',
      bridgeProgress: b,
      frameIndex: b < 0.5 ? COLLISION_END_INDEX : EARTH_START_INDEX
    };
  }
  const t = (p - BRIDGE_END) / (1 - BRIDGE_END);
  return {
    mode: 'earth',
    localProgress: t,
    frameIndex: EARTH_START_INDEX + Math.round(t * (frameCount - 1 - EARTH_START_INDEX))
  };
}

function fitSequence() {
  const parent = sequenceCanvas.parentElement;
  const w = parent.clientWidth || innerWidth;
  const h = parent.clientHeight || innerHeight;
  // High-clarity Retina DPR budget (up to 2x within ~5.2M pixels)
  const dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5200000 / Math.max(1, w * h)));
  sequenceCanvas.width = Math.max(1, Math.round(w * dpr));
  sequenceCanvas.height = Math.max(1, Math.round(h * dpr));
  sequenceCtx.imageSmoothingEnabled = true;
  sequenceCtx.imageSmoothingQuality = 'high';
  renderSequence(currentProgress, 0, true);
}

function updateFrameLoadProgress() {
  $('loadbar').style.width = Math.min(100, (loaded / frameCount) * 100) + '%';
}

function findNearestLoadedFrame(targetIndex) {
  if (isFrameReady(frames[targetIndex])) return targetIndex;
  const inEarth = targetIndex >= EARTH_START_INDEX;
  const minBound = inEarth ? EARTH_START_INDEX : 0;
  const maxBound = inEarth ? frameCount - 1 : COLLISION_END_INDEX;
  for (let offset = 1; offset <= maxBound - minBound; offset++) {
    const prev = targetIndex - offset;
    if (prev >= minBound && isFrameReady(frames[prev])) return prev;
    const next = targetIndex + offset;
    if (next <= maxBound && isFrameReady(frames[next])) return next;
  }
  for (let offset = 1; offset < frameCount; offset++) {
    const prev = targetIndex - offset;
    if (prev >= 0 && isFrameReady(frames[prev])) return prev;
    const next = targetIndex + offset;
    if (next < frameCount && isFrameReady(frames[next])) return next;
  }
  return -1;
}

const frameUrl = (index) => `/assets/frames/v3/frame-${String(index + 1).padStart(3, '0')}.webp`;

async function decodeFrameViaImage(url) {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  if (typeof image.decode === 'function') {
    await image.decode();
    return image;
  }
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = reject;
  });
}

function loadFrame(index, priority = 'low') {
  if (index < 0 || index >= frameCount) return Promise.resolve(null);
  if (isFrameReady(frames[index])) return Promise.resolve(frames[index]);
  if (framePromises[index]) return framePromises[index];
  if (failedFrames.has(index)) return Promise.resolve(null);

  const url = frameUrl(index);
  const promise = (async () => {
    try {
      let decoded;
      if (supportsImageBitmap) {
        const res = await fetch(url, priority === 'high' ? { priority: 'high' } : undefined);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        decoded = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
      } else {
        decoded = await decodeFrameViaImage(url);
      }
      frames[index] = decoded;
      framePromises[index] = null;
      loaded++;
      updateFrameLoadProgress();
      if (index === initialFrameIndex && $('sequenceStatus').textContent === 'CINEMATIC FRAME IS STILL LOADING') {
        $('sequenceStatus').textContent = '';
      }
      if (currentFrame === index || lastRenderKey === '' || index === COLLISION_END_INDEX || index === EARTH_START_INDEX) {
        renderSequence(currentProgress, 0, true);
      }
      return decoded;
    } catch (error) {
      failedFrames.add(index);
      framePromises[index] = null;
      loaded++;
      updateFrameLoadProgress();
      const failedNumber = String(index + 1).padStart(3, '0');
      $('sequenceStatus').textContent = `SEQUENCE FRAME ${failedNumber} FAILED TO LOAD`;
      console.error(`Unable to load homepage animation frame ${failedNumber}.`, error);
      return null;
    }
  })();

  framePromises[index] = promise;
  return promise;
}

function renderSequence(progress, velocity = 0, force = false) {
  currentProgress = clamp(progress, 0, 1);
  const state = progressToTimeline(currentProgress);
  currentFrame = state.frameIndex;

  const cw = sequenceCanvas.width;
  const ch = sequenceCanvas.height;

  if (state.mode === 'bridge') {
    if (!isFrameReady(frames[COLLISION_END_INDEX]) && !failedFrames.has(COLLISION_END_INDEX)) loadFrame(COLLISION_END_INDEX, 'high');
    if (!isFrameReady(frames[EARTH_START_INDEX]) && !failedFrames.has(EARTH_START_INDEX)) loadFrame(EARTH_START_INDEX, 'high');
    const key = `bridge:${Math.round(state.bridgeProgress * 1000)}:${cw}x${ch}`;
    if (force || key !== lastRenderKey) {
      drawSweepBridge(state.bridgeProgress, velocity, cw, ch);
      lastRenderKey = key;
    }
  } else {
    const readyIndex = findNearestLoadedFrame(currentFrame);
    if (readyIndex < 0) {
      if (!failedFrames.has(currentFrame)) loadFrame(currentFrame, 'high');
      return;
    }
    if (readyIndex !== currentFrame && !failedFrames.has(currentFrame)) loadFrame(currentFrame, 'high');

    // Subtle continuous camera breathing/scale-drift matching both ends of the sweep bridge seamlessly
    let scale = 1;
    let rot = 0;
    let tx = 0;
    let ty = 0;
    if (!prefersReducedMotion) {
      if (state.mode === 'collision') {
        const push = Math.pow(state.localProgress, 1.35);
        scale = 1 + push * 0.04; // lands at 1.04 matching bridge b=0
        rot = Math.sin(state.localProgress * Math.PI) * -0.0045;
        ty = -ch * Math.sin(state.localProgress * Math.PI) * 0.006;
      } else {
        const settle = easeOutCubic(state.localProgress);
        scale = 1.05 - settle * 0.05; // starts at 1.05 matching bridge b=1
        rot = (1 - settle) * 0.003;
      }
    }

    const key = `${state.mode}:${readyIndex}:${scale.toFixed(4)}:${cw}x${ch}`;
    if (force || key !== lastRenderKey) {
      const img = frames[readyIndex];
      sequenceCtx.fillStyle = '#02060e';
      sequenceCtx.fillRect(0, 0, cw, ch);
      drawImageTransformed(sequenceCtx, img, cw, ch, scale, tx, ty, rot, 1, 0.5, 0.5);
      lastRenderKey = key;
    }
  }

  $('frameNo').textContent = String(currentFrame + 1).padStart(3, '0');
  $('storyCaption').textContent = [...captions].reverse().find((x) => currentProgress >= x[0])?.[1] || captions[0][1];
}

const storyBeats = [...document.querySelectorAll('.story-beat')];
const journeyLinks = [...document.querySelectorAll('.journey-link')];
const journeyNav = document.querySelector('.journey-nav');
const storyShade = $('storyShade');
const frameCounter = $('frameCounter');
const storyCaption = $('storyCaption');

function updateJourney(progress) {
  let activeBeat = -1;
  storyBeats.forEach((beat, index) => {
    const start = Number(beat.dataset.beat);
    const end = Number(beat.dataset.beatEnd ?? 1.01);
    if (progress >= start && progress < end) activeBeat = index;
  });
  storyBeats.forEach((beat, index) => {
    const active = index === activeBeat;
    beat.classList.toggle('is-active', active);
    beat.setAttribute('aria-hidden', String(!active));
    beat.inert = !active;
  });

  const inQuietCinema = progress >= 0.49 && progress < 0.84;
  const inEarthReveal = progress >= BRIDGE_END;
  if (storyShade) {
    storyShade.classList.toggle('is-cinema', progress >= 0.46 && progress < BRIDGE_END);
    storyShade.classList.toggle('is-earth', inEarthReveal);
  }
  if (journeyNav) journeyNav.classList.toggle('is-quiet', progress >= 0.50 && progress < 0.84);
  if (frameCounter) frameCounter.classList.toggle('is-quiet', progress >= BRIDGE_START - 0.02 && progress < BRIDGE_END + 0.02);
  if (storyCaption) storyCaption.classList.toggle('is-quiet', progress >= BRIDGE_START - 0.02 && progress < BRIDGE_END + 0.02);

  journeyLinks.forEach((link, index) => {
    const visible = !inQuietCinema && progress >= Number(link.dataset.reveal);
    const active =
      (activeBeat === 0 && index === 0) ||
      (activeBeat === 1 && index === 1) ||
      (activeBeat === 2 && index === 2) ||
      (activeBeat === 3 && index === 6);
    link.classList.toggle('is-visible', visible);
    link.classList.toggle('is-active', active && visible);
    link.setAttribute('aria-hidden', String(!visible));
    link.tabIndex = visible ? 0 : -1;
    link.inert = !visible;
    if (active && visible) link.setAttribute('aria-current', 'step');
    else link.removeAttribute('aria-current');
  });

  const showScrollCue = progress < 0.01;
  const scrollCue = $('scrollCue');
  scrollCue.classList.toggle('is-hidden', !showScrollCue);
  scrollCue.setAttribute('aria-hidden', String(!showScrollCue));
  scrollCue.tabIndex = showScrollCue ? 0 : -1;
  scrollCue.inert = !showScrollCue;
  $('scrollProgress').style.width = (progress * 100) + '%';
}

const getScrollDistancePx = () => {
  const vhFactor = prefersReducedMotion ? 1.8 : innerWidth <= 620 ? 2.4 : 3.2;
  return Math.max(1, Math.round(innerHeight * vhFactor));
};

const hideLoading = () => $('loading').classList.add('done');
setTimeout(hideLoading, 1800);

const waitAtMost = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

const storyParent = sequenceCanvas.parentElement;
const resizeObserver = new ResizeObserver(fitSequence);
resizeObserver.observe(storyParent);
addEventListener('resize', fitSequence, { passive: true });
const onReducedMotionChange = (event) => {
  prefersReducedMotion = event.matches;
  renderSequence(currentProgress, 0, true);
};
if (reducedMotionQuery.addEventListener) reducedMotionQuery.addEventListener('change', onReducedMotionChange);
else if (reducedMotionQuery.addListener) reducedMotionQuery.addListener(onReducedMotionChange);

// Paint Frame 1 immediately and pre-decode opening runway so scrolling never stalls at load
fitSequence();
const startupFrame = await waitAtMost(loadFrame(initialFrameIndex, 'high'), 1600);
if (!startupFrame && !failedFrames.has(initialFrameIndex)) {
  $('sequenceStatus').textContent = 'CINEMATIC FRAME IS STILL LOADING';
}
window.scrollTo(0, 0);
renderSequence(0, 0, true);
updateJourney(0);

// Pre-decode first contiguous scrolling frames (1..12) before lifting the loader (max ~900ms)
const openingRunway = [];
for (let i = 1; i < Math.min(13, frameCount); i++) openingRunway.push(i);
await waitAtMost(Promise.all(openingRunway.map((i) => loadFrame(i, 'high'))), 900);
hideLoading();

// Scroll-ahead priority streamer: always decodes frames immediately ahead of the user's current position
function pickNextBatch(count) {
  const batch = [];
  const added = new Set();
  const tryAdd = (idx) => {
    if (idx < 0 || idx >= frameCount || added.has(idx) || isFrameReady(frames[idx]) || framePromises[idx] || failedFrames.has(idx)) return false;
    added.add(idx);
    batch.push(idx);
    return batch.length >= count;
  };

  // Prioritize immediate scroll runway ahead of current position
  for (let offset = 1; offset <= frameCount; offset++) {
    if (tryAdd(currentFrame + offset * scrollDirection)) return batch;
  }
  // Ensure sweep bridge endpoints & final Earth frame are warm early
  if (tryAdd(COLLISION_END_INDEX)) return batch;
  if (tryAdd(EARTH_START_INDEX)) return batch;
  if (tryAdd(frameCount - 1)) return batch;
  // Backfill remaining frames cleanly
  for (let idx = 0; idx < frameCount; idx++) {
    if (tryAdd(idx)) return batch;
  }
  return batch;
}

async function streamRemainingFrames() {
  const yieldFrame = () => new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 60 });
    else setTimeout(resolve, 16);
  });

  // Warm bridge endpoints right away in parallel with opening runway finish
  await Promise.all([
    loadFrame(COLLISION_END_INDEX, 'low'),
    loadFrame(EARTH_START_INDEX, 'low'),
    loadFrame(frameCount - 1, 'low')
  ]);

  while (loaded < frameCount) {
    const batch = pickNextBatch(3);
    if (!batch.length) break;
    await Promise.all(batch.map((i) => loadFrame(i, 'low')));
    await yieldFrame();
  }
}

void streamRemainingFrames();

// Zero-dependency damped rAF sticky-scroll engine (active immediately from first paint)
const scrollTail = document.querySelector('.story-scroll-tail');
let targetProgress = 0;
let smoothedProgress = 0;
let prevSmoothedProgress = 0;
let scrollRaf = 0;

function applyFallbackHeight() {
  const pct = Math.round((getScrollDistancePx() / Math.max(1, innerHeight)) * 100);
  if (scrollTail.style.height !== `${pct}vh`) scrollTail.style.height = `${pct}vh`;
}

function stepSmoothScroll() {
  scrollRaf = 0;
  const delta = targetProgress - smoothedProgress;
  const lerpFactor = prefersReducedMotion ? 0.55 : 0.22;
  if (Math.abs(delta) < 0.0003) {
    smoothedProgress = targetProgress;
  } else {
    smoothedProgress += delta * lerpFactor;
    scrollRaf = requestAnimationFrame(stepSmoothScroll);
  }
  const velocity = (smoothedProgress - prevSmoothedProgress) * 60;
  if (Math.abs(velocity) > 0.01) scrollDirection = velocity >= 0 ? 1 : -1;
  prevSmoothedProgress = smoothedProgress;
  renderSequence(smoothedProgress, velocity);
  updateJourney(smoothedProgress);
}

function updateScroll() {
  const next = clamp(scrollY / getScrollDistancePx(), 0, 1);
  if (Math.abs(next - targetProgress) > 0.0001) {
    scrollDirection = next >= targetProgress ? 1 : -1;
    targetProgress = next;
    if (!scrollRaf) scrollRaf = requestAnimationFrame(stepSmoothScroll);
  }
}

const onResizeScroll = () => {
  applyFallbackHeight();
  updateScroll();
};
applyFallbackHeight();
addEventListener('scroll', updateScroll, { passive: true });
addEventListener('resize', onResizeScroll, { passive: true });
updateScroll();

addEventListener('pagehide', () => {
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  resizeObserver.disconnect();
  removeEventListener('resize', fitSequence);
  removeEventListener('resize', onResizeScroll);
  removeEventListener('scroll', updateScroll);
  if (reducedMotionQuery.removeEventListener) reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
  else if (reducedMotionQuery.removeListener) reducedMotionQuery.removeListener(onReducedMotionChange);
  for (let i = 0; i < frames.length; i++) {
    if (frames[i] && typeof frames[i].close === 'function') {
      frames[i].close();
      frames[i] = null;
    }
  }
});
const simulationDialog=$('simulation');
let simulationControllerPromise=null;
async function openIllustrativeSimulation(){
  try{
    if(!simulationControllerPromise)simulationControllerPromise=createIllustrativeSimulation();
    const controller=await simulationControllerPromise;
    if(simulationDialog.open){controller.resize();controller.start()}
  }catch(error){
    simulationControllerPromise=null;
    $('simStatus').textContent='ILLUSTRATIVE 3D VIEW UNAVAILABLE — WEBGL COULD NOT BE INITIALISED.';
    console.error('Unable to initialize the illustrative 3D simulation:',error);
  }
}
document.querySelectorAll('[data-chapter-target]').forEach(link=>link.addEventListener('click',event=>{event.preventDefault();const dialog=$(link.dataset.chapterTarget);if(!dialog)return;const openDialog=link.closest('dialog');if(openDialog)openDialog.close();dialog.showModal();document.querySelector('.topbar nav').classList.remove('open');$('menuBtn').setAttribute('aria-expanded','false');requestAnimationFrame(()=>{if(dialog===simulationDialog)void openIllustrativeSimulation()})}));
document.querySelectorAll('.dialog-close').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
document.querySelectorAll('.chapter-dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()}));
document.querySelectorAll('a[href="#home"]').forEach(link=>link.addEventListener('click',event=>{event.preventDefault();const openDialog=link.closest('dialog');if(openDialog)openDialog.close();history.replaceState(null,'','#home');requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'smooth'}))}));
$('menuBtn').addEventListener('click',()=>{const nav=document.querySelector('.topbar nav');const open=nav.classList.toggle('open');$('menuBtn').setAttribute('aria-expanded',String(open))});
document.querySelectorAll('.topbar nav a').forEach(a=>a.addEventListener('click',()=>{document.querySelector('.topbar nav').classList.remove('open');$('menuBtn').setAttribute('aria-expanded','false')}));
document.querySelector('[data-scroll-start]').addEventListener('click',event=>{event.preventDefault();window.scrollBy({top:innerHeight*.18,behavior:'smooth'})});

async function createIllustrativeSimulation(){
const THREE=await import('three');
// Interactive illustrative 3D orbital environment
const canvas=$('simCanvas');
const simWrap=canvas.parentElement;
const initialWidth=simWrap.clientWidth||1,initialHeight=simWrap.clientHeight||1;
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(initialWidth,initialHeight,false);renderer.outputColorSpace=THREE.SRGBColorSpace;
const scene=new THREE.Scene();scene.background=new THREE.Color(0x030811);
const camera=new THREE.PerspectiveCamera(43,initialWidth/initialHeight,.1,100);camera.position.set(0,2.2,8.5);camera.lookAt(0,0,0);
scene.add(new THREE.AmbientLight(0x8ca9c8,1.1));const sun=new THREE.DirectionalLight(0xffffff,2.7);sun.position.set(-4,3,5);scene.add(sun);
const root=new THREE.Group();scene.add(root);
const earthGeo=new THREE.SphereGeometry(1.72,72,72);
const earthMat=new THREE.MeshPhongMaterial({color:0x245b83,shininess:18,specular:0x345d79});
const earth=new THREE.Mesh(earthGeo,earthMat);root.add(earth);
// Procedural ocean/continent texture: stylised scientific globe, not geographic data.
const texCanvas=document.createElement('canvas');texCanvas.width=1024;texCanvas.height=512;const ctx=texCanvas.getContext('2d');
const grad=ctx.createLinearGradient(0,0,0,512);grad.addColorStop(0,'#163d5b');grad.addColorStop(.5,'#28658a');grad.addColorStop(1,'#102d49');ctx.fillStyle=grad;ctx.fillRect(0,0,1024,512);
ctx.fillStyle='#78927e';ctx.globalAlpha=.82;
const land=[[[110,100],[170,58],[250,78],[280,135],[235,178],[195,235],[140,204],[105,150]],[[270,250],[330,280],[348,360],[315,450],[275,390],[260,315]],[[450,100],[510,68],[565,88],[610,130],[590,178],[540,165],[510,220],[470,185]],[[570,235],[630,218],[675,260],[660,330],[615,390],[580,330]],[[700,95],[780,65],[870,110],[850,165],[780,180],[730,145]],[[820,280],[890,260],[940,305],[915,365],[850,350]]];
land.forEach(poly=>{ctx.beginPath();poly.forEach((p,i)=>i?ctx.lineTo(...p):ctx.moveTo(...p));ctx.closePath();ctx.fill()});ctx.globalAlpha=1;
const earthTex=new THREE.CanvasTexture(texCanvas);earthTex.colorSpace=THREE.SRGBColorSpace;earth.material.map=earthTex;earth.material.color.set(0xffffff);
new THREE.TextureLoader().load('/assets/textures/earth-blue-marble.jpg',texture=>{texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=renderer.capabilities.getMaxAnisotropy();earth.material.map=texture;earth.material.needsUpdate=true;earthTex.dispose()});
const atmosphere=new THREE.Mesh(new THREE.SphereGeometry(1.79,64,64),new THREE.MeshBasicMaterial({color:0x5abce5,transparent:true,opacity:.13,side:THREE.BackSide}));root.add(atmosphere);
// star field
const starPos=[];for(let i=0;i<1400;i++){const v=new THREE.Vector3((Math.random()-.5)*35,(Math.random()-.5)*22,(Math.random()-.5)*35);if(v.length()<5)v.multiplyScalar(2);starPos.push(v.x,v.y,v.z)}const starsGeo=new THREE.BufferGeometry();starsGeo.setAttribute('position',new THREE.Float32BufferAttribute(starPos,3));scene.add(new THREE.Points(starsGeo,new THREE.PointsMaterial({color:0x9eb9d1,size:.025,transparent:true,opacity:.7})));
const orbitGroup=new THREE.Group();root.add(orbitGroup);const activeGroup=new THREE.Group(),deadGroup=new THREE.Group(),debrisGroup=new THREE.Group();root.add(activeGroup,deadGroup,debrisGroup);
function orbitLine(radius,tilt,color,opacity=.42){const pts=[];for(let i=0;i<=220;i++){const a=i/220*Math.PI*2;pts.push(new THREE.Vector3(Math.cos(a)*radius,Math.sin(a)*radius*.28,Math.sin(a)*radius*.96))}const geo=new THREE.BufferGeometry().setFromPoints(pts);const line=new THREE.LineLoop(geo,new THREE.LineBasicMaterial({color,transparent:true,opacity}));line.rotation.set(tilt*.7,tilt,tilt*.35);orbitGroup.add(line);return line}
[2.2,2.65,3.05,3.45].forEach((r,i)=>orbitLine(r,.15+i*.24,i%2?0xd99b60:0x4bbdd0,.32));
function makeSatellite(color=0x7dd8e7,scale=1){const g=new THREE.Group();const body=new THREE.Mesh(new THREE.BoxGeometry(.12,.17,.22),new THREE.MeshStandardMaterial({color:0xb5c4ce,metalness:.65,roughness:.38}));g.add(body);const panelMat=new THREE.MeshStandardMaterial({color,metalness:.35,roughness:.45,emissive:color,emissiveIntensity:.08});[-1,1].forEach(s=>{const p=new THREE.Mesh(new THREE.BoxGeometry(.42,.025,.2),panelMat);p.position.x=s*.29;g.add(p)});const antenna=new THREE.Mesh(new THREE.ConeGeometry(.035,.16,8),new THREE.MeshStandardMaterial({color:0xd9e0e7,metalness:.5}));antenna.position.y=.15;g.add(antenna);g.scale.setScalar(scale);return g}
const objects=[];
function addOrbiter(type,index,radius,phase,tilt){const isActive=type==='active';const g=isActive?makeSatellite():new THREE.Mesh(new THREE.BoxGeometry(.15,.1,.18),new THREE.MeshStandardMaterial({color:0xc28a55,metalness:.6,roughness:.6}));g.userData={type,index,radius,phase,tilt,speed:(isActive?1:0.72)*(index%2?1:-1)*(.12+Math.random()*.07)};g.rotation.set(tilt,phase,0);(isActive?activeGroup:deadGroup).add(g);objects.push(g);return g}
for(let i=0;i<9;i++)addOrbiter('active',i,2.25+(i%3)*.48,i/9*Math.PI*2,.18+(i%4)*.22);
for(let i=0;i<7;i++)addOrbiter('defunct',i,2.55+(i%4)*.28,i/7*Math.PI*2,.35+(i%3)*.3);
let debris=[];function addDebris(n){for(let i=0;i<n;i++){const m=new THREE.Mesh(new THREE.IcosahedronGeometry(.018+Math.random()*.018,0),new THREE.MeshStandardMaterial({color:i%3?0xa9b7c5:0xd49b67,metalness:.7,roughness:.55}));m.userData={a:Math.random()*Math.PI*2,r:2.15+Math.random()*1.4,y:(Math.random()-.5)*.8,speed:(Math.random()-.5)*.18,tilt:(Math.random()-.5)*.9};debrisGroup.add(m);debris.push(m)}}
addDebris(260);
let density=55,paused=false,collisionActive=false,collisionTimer=0;const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let drag=false,lastX=0,lastY=0,rotX=0,rotY=0,selected=null;
function updateDebris(){debris.forEach((m,i)=>m.visible=i<Math.round(density*3.2))}
function setVisible(){activeGroup.visible=$('showActive').checked;deadGroup.visible=$('showDefunct').checked;debrisGroup.visible=$('showDebris').checked;orbitGroup.visible=$('showOrbits').checked}
['showActive','showDefunct','showDebris','showOrbits'].forEach(id=>$(id).addEventListener('change',setVisible));$('density').addEventListener('input',e=>{density=+e.target.value;$('densityValue').textContent=density+'%';updateDebris()});
function resetScene(){density=55;$('density').value=55;$('densityValue').textContent='55%';$('showActive').checked=$('showDefunct').checked=$('showDebris').checked=$('showOrbits').checked=true;setVisible();collisionActive=false;collisionTimer=0;debris.forEach(m=>m.userData.extra=false);updateDebris();$('simStatus').textContent='● SIMULATION RUNNING';$('objectCard').classList.remove('show');paused=false;$('pauseBtn').innerHTML='Ⅱ &nbsp; PAUSE'}
$('pauseBtn').addEventListener('click',()=>{paused=!paused;$('pauseBtn').innerHTML=paused?'▶ &nbsp; RESUME':'Ⅱ &nbsp; PAUSE';$('simStatus').textContent=paused?'Ⅱ SIMULATION PAUSED':'● SIMULATION RUNNING'});$('resetBtn').addEventListener('click',resetScene);
$('collisionBtn').addEventListener('click',()=>{collisionActive=true;collisionTimer=0;$('simStatus').textContent='● HYPOTHETICAL COLLISION';density=Math.min(100,density+22);$('density').value=density;$('densityValue').textContent=density+'%';updateDebris();debris.forEach((m,i)=>{if(i<70){m.userData.extra=true;m.userData.a=Math.random()*Math.PI*2;m.userData.r=2.2+Math.random()*1.45}})});
$('closeCard').addEventListener('click',()=>$('objectCard').classList.remove('show'));
function resizeSim(){const w=simWrap.clientWidth,h=simWrap.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}new ResizeObserver(resizeSim).observe(simWrap);resizeSim();
canvas.addEventListener('pointerdown',e=>{drag=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(drag){rotY+=(e.clientX-lastX)*.006;rotX+=(e.clientY-lastY)*.004;lastX=e.clientX;lastY=e.clientY}});canvas.addEventListener('pointerup',()=>drag=false);canvas.addEventListener('pointercancel',()=>drag=false);canvas.addEventListener('wheel',e=>{e.preventDefault();camera.position.z=THREE.MathUtils.clamp(camera.position.z+e.deltaY*.004,5,13)},{passive:false});
canvas.addEventListener('click',e=>{const rect=canvas.getBoundingClientRect();pointer.x=((e.clientX-rect.left)/rect.width)*2-1;pointer.y=-((e.clientY-rect.top)/rect.height)*2+1;raycaster.setFromCamera(pointer,camera);const hits=raycaster.intersectObjects([...activeGroup.children,...deadGroup.children],true);if(hits.length){let obj=hits[0].object;while(obj.parent&&obj.parent!==activeGroup&&obj.parent!==deadGroup)obj=obj.parent;const d=obj.userData;if(d.type){$('objectName').textContent=(d.type==='active'?'ACTIVE-SAT-':'INACTIVE-')+String(d.index+1).padStart(2,'0');$('objectDesc').textContent=d.type==='active'?'Illustrative operational satellite following a modelled orbital path.':'Illustrative defunct spacecraft represented in the orbital environment.';$('objectCard').classList.add('show')}}});
const clock=new THREE.Clock();let animationHandle=0;
function animate(){
  animationHandle=0;
  if(!simulationDialog.open||document.hidden)return;
  const dt=Math.min(clock.getDelta(),.04);
  if(!paused){earth.rotation.y+=dt*.035;activeGroup.children.forEach(g=>moveOrbiter(g,dt));deadGroup.children.forEach(g=>moveOrbiter(g,dt));debris.forEach(m=>{m.userData.a+=dt*(m.userData.speed+(m.userData.extra?.5:0));const d=m.userData,r=d.r;m.position.set(Math.cos(d.a)*r,Math.sin(d.a*1.7)*d.y,Math.sin(d.a)*r);m.rotation.x+=dt*.4;m.rotation.y+=dt*.3});if(collisionActive){collisionTimer+=dt;if(collisionTimer>8){collisionActive=false;$('simStatus').textContent='● SIMULATION RUNNING'}}}
  root.rotation.y=rotY;root.rotation.x=rotX;renderer.render(scene,camera);animationHandle=requestAnimationFrame(animate);
}
function startAnimation(){if(!animationHandle&&simulationDialog.open&&!document.hidden){clock.getDelta();animationHandle=requestAnimationFrame(animate)}}
function stopAnimation(){if(animationHandle){cancelAnimationFrame(animationHandle);animationHandle=0}}
simulationDialog.addEventListener('close',stopAnimation);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAnimation();else startAnimation()});
function moveOrbiter(g,dt){const d=g.userData;d.phase+=dt*d.speed;g.position.set(Math.cos(d.phase)*d.radius,Math.sin(d.phase*1.8)*d.tilt,Math.sin(d.phase)*d.radius);g.rotation.y=d.phase+1}
updateDebris();setVisible();
return {resize:resizeSim,start:startAnimation};
}
setTimeout(hideLoading, 120);
