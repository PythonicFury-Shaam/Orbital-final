import {
  initOrbitalTransitions,
  navigateWithTransition,
  consumeReturningHomeFlag,
  shouldUseReducedMotion
} from './assets/js/orbital-transitions.js';

const $ = (id) => document.getElementById(id);

const DESKTOP_LOOP_SRC = '/assets/video/orbital-loop.mp4?v=2';
const MOBILE_LOOP_SRC = '/assets/video/orbital-loop-mobile.mp4?v=2';

const journeyStage = $('journeyStage');
const hero = $('home');
const video = $('introVideo');
const earthLayer = $('heroEarthLayer');
const portalCanvas = $('portalCanvas');
const portalCtx = portalCanvas ? portalCanvas.getContext('2d') : null;
const heroContent = $('heroContent');
const heroScrim = $('heroScrim');
const portalPhaseLabel = $('portalPhaseLabel');
const portalProgressBar = $('portalProgressBar');
const heroScrollCue = $('heroScrollCue');
const playIntroBtn = $('playIntroBtn');
const stage1Desc = $('stage1Desc');
const stageEls = [1, 2, 3].map((n) => $(`stage${n}`));
const tickEls = Array.from(document.querySelectorAll('#stageTicks span'));

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileQuery = window.matchMedia('(max-width: 720px)');

let currentVideoSrc = window.__ORBITAL_VIDEO_SRC || '';
let portalHandoverDone = false;
let scrollRaf = 0;
let lastProgress = 0;
let loadWatchdog = 0;
let deferredAssetsLoaded = false;

// Independent one-shot timer queue for the three-stage narrative sequence
// (completely decoupled from video loop events so looping never restarts text)
let introTimers = [];
let introSequenceCompleted = false;
let introSequenceStarted = false;

// Precomputed 3D depth stars & foreground passing satellites for the scroll portal
const portalStars = Array.from({ length: 165 }, (_, i) => {
  const angle = ((i * 137.508) % 360) * (Math.PI / 180);
  const radius = 0.06 + (((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1) * 0.94;
  const depth = 0.25 + (((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1) * 1.15;
  const size = 0.7 + ((i * 5) % 9) * 0.16;
  const tint = i % 11 === 0 ? '145,228,250' : i % 19 === 0 ? '251,210,152' : '220,236,250';
  return { angle, radius, depth, size, tint };
});

const portalSatellites = [
  { angle: -2.42, baseR: 0.22, speed: 1.45, scale: 1.25, tilt: -0.32 },
  { angle: -0.58, baseR: 0.18, speed: 1.72, scale: 1.05, tilt: 0.26 },
  { angle: 0.85, baseR: 0.25, speed: 1.32, scale: 0.92, tilt: -0.45 },
  { angle: 2.38, baseR: 0.20, speed: 1.60, scale: 1.18, tilt: 0.38 },
  { angle: -1.48, baseR: 0.29, speed: 1.15, scale: 0.78, tilt: 0.12 },
  { angle: 1.62, baseR: 0.31, speed: 1.22, scale: 0.84, tilt: -0.18 }
];

function shouldUseLightVideo() {
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const slowNet = Boolean(conn && (conn.saveData || /^(slow-2g|2g|3g)$/.test(conn.effectiveType || '')));
  const lowDevice = Boolean(
    (navigator.deviceMemory && navigator.deviceMemory <= 2) ||
    (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4)
  );
  return mobileQuery.matches || slowNet || lowDevice;
}

function loadEarthFallbackNow() {
  if (earthLayer && !earthLayer.getAttribute('src') && earthLayer.dataset.src) {
    earthLayer.src = earthLayer.dataset.src;
  }
}

function scheduleDeferredAssets() {
  if (deferredAssetsLoaded) return;
  deferredAssetsLoaded = true;
  const run = () => {
    loadEarthFallbackNow();
    if (!document.querySelector('link[rel="prefetch"][href="/visualiser"]')) {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.href = '/visualiser';
      document.head.appendChild(link);
    }
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 1200);
}

function clearWatchdog() {
  if (loadWatchdog) {
    clearTimeout(loadWatchdog);
    loadWatchdog = 0;
  }
}

function clearIntroTimers() {
  introTimers.forEach((id) => clearTimeout(id));
  introTimers = [];
}

function queueIntroStep(delayMs, fn) {
  introTimers.push(setTimeout(fn, delayMs));
}

function setActiveStage(stageNumber, exitPrevious = true) {
  if (hero) hero.dataset.introStage = String(stageNumber);
  stageEls.forEach((el, idx) => {
    if (!el) return;
    const num = idx + 1;
    if (num === stageNumber) {
      el.classList.remove('is-exiting');
      el.classList.add('is-active');
      el.setAttribute('aria-hidden', 'false');
    } else if (exitPrevious && el.classList.contains('is-active')) {
      el.classList.remove('is-active');
      el.classList.add('is-exiting');
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.classList.remove('is-active', 'is-exiting');
      el.setAttribute('aria-hidden', 'true');
    }
  });
  tickEls.forEach((tick, idx) => {
    const num = idx + 1;
    tick.classList.toggle('is-active', num === stageNumber);
    tick.classList.toggle('is-done', num < stageNumber);
  });
}

function showFinalSettledState() {
  clearIntroTimers();
  introSequenceStarted = true;
  introSequenceCompleted = true;
  if (stage1Desc) stage1Desc.classList.add('is-revealed');
  setActiveStage(3, false);
  if (hero) hero.dataset.cue = 'visible';
}

function startIntroSequence() {
  if (introSequenceStarted || introSequenceCompleted) return;
  introSequenceStarted = true;

  if (shouldUseReducedMotion()) {
    showFinalSettledState();
    return;
  }

  // Stage 1: ORBITAL title & tagline appear immediately; brief description follows smoothly
  setActiveStage(1, false);
  if (hero) hero.dataset.cue = 'hidden';

  queueIntroStep(750, () => {
    if (stage1Desc) stage1Desc.classList.add('is-revealed');
  });

  // Transition Stage 1 -> Stage 2 (The Problem)
  queueIntroStep(4200, () => {
    const s1 = stageEls[0];
    if (s1) {
      s1.classList.remove('is-active');
      s1.classList.add('is-exiting');
      s1.setAttribute('aria-hidden', 'true');
    }
  });

  queueIntroStep(4750, () => {
    setActiveStage(2, false);
  });

  // Transition Stage 2 -> Stage 3 (How ORBITAL Helps)
  queueIntroStep(9100, () => {
    const s2 = stageEls[1];
    if (s2) {
      s2.classList.remove('is-active');
      s2.classList.add('is-exiting');
      s2.setAttribute('aria-hidden', 'true');
    }
  });

  queueIntroStep(9650, () => {
    setActiveStage(3, false);
  });

  // Reveal SCROLL TO ENTER VISUALISER and keep it settled indefinitely
  queueIntroStep(10650, () => {
    introSequenceCompleted = true;
    if (hero) hero.dataset.cue = 'visible';
  });
}

function setHeroState(state) {
  if (!hero) return;
  hero.dataset.state = state;
  if (playIntroBtn) playIntroBtn.hidden = state !== 'blocked';
  if (state === 'fallback' || state === 'reduced') loadEarthFallbackNow();
}

function ensureLoopSource() {
  if (!video) return '';
  // Reuse early bootstrap src without interrupting active download via video.load()
  const desired = currentVideoSrc || (shouldUseLightVideo() ? MOBILE_LOOP_SRC : DESKTOP_LOOP_SRC);
  if (video.getAttribute('src') !== desired) {
    currentVideoSrc = desired;
    video.src = desired;
  }
  return desired;
}

async function startLoopingVideo() {
  if (!video) {
    setHeroState('fallback');
    return;
  }
  if (shouldUseReducedMotion()) {
    video.pause();
    setHeroState('reduced');
    return;
  }

  video.loop = true;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  if ('disableRemotePlayback' in video) video.disableRemotePlayback = true;
  ensureLoopSource();

  // If the early script already started playback before this module executed, sync state cleanly
  if (!video.paused && video.readyState >= 2) {
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
    return;
  }

  clearWatchdog();
  loadWatchdog = setTimeout(() => {
    if (video.readyState < 2 && video.paused) {
      setHeroState('fallback');
    }
  }, 8000);

  try {
    const p = video.play();
    if (p && typeof p.then === 'function') await p;
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
  } catch {
    clearWatchdog();
    if (video.error) setHeroState('fallback');
    else setHeroState('blocked');
  }
}

function resizePortalCanvas() {
  if (!portalCanvas || !portalCtx) return { w: 1, h: 1 };
  const maxDpr = shouldUseLightVideo() ? 1.5 : 2;
  const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (portalCanvas.width !== Math.round(w * dpr) || portalCanvas.height !== Math.round(h * dpr)) {
    portalCanvas.width = Math.round(w * dpr);
    portalCanvas.height = Math.round(h * dpr);
  }
  portalCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}

function drawSatelliteSilhouette(c, x, y, scale, tilt, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.globalAlpha = alpha;
  const w = 10 * scale;
  const h = 6 * scale;
  const wing = 22 * scale;
  c.fillStyle = '#183f66';
  c.strokeStyle = 'rgba(124, 228, 250, 0.78)';
  c.lineWidth = Math.max(0.8, 0.9 * scale * 0.45);
  c.fillRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.fillRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  c.fillStyle = '#c8d6e3';
  c.fillRect(-w * 0.5, -h * 0.85, w, h * 1.7);
  c.fillStyle = 'rgba(255, 240, 200, 0.6)';
  c.fillRect(-w * 0.15, -h * 0.6, w * 0.3, h * 0.4);
  c.restore();
}

function renderPortalFrame(progress) {
  if (!portalCanvas || !portalCtx || progress <= 0.04) return;
  const { w, h } = resizePortalCanvas();
  portalCtx.clearRect(0, 0, w, h);
  const p = Math.min(1, Math.max(0, (progress - 0.04) / 0.96));
  const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const maxR = Math.hypot(w, h) * 0.58;

  // Deepening space veil smoothly merging Earth poster into Visualiser space
  const veilAlpha = Math.min(0.86, Math.pow(p, 1.35) * 0.84);
  const veil = portalCtx.createRadialGradient(cx, cy, maxR * (0.14 + ease * 0.12), cx, cy, maxR * 0.95);
  veil.addColorStop(0, `rgba(6, 20, 38, ${veilAlpha * 0.25})`);
  veil.addColorStop(0.55, `rgba(3, 10, 22, ${veilAlpha * 0.88})`);
  veil.addColorStop(1, `rgba(2, 6, 14, ${Math.min(1, veilAlpha + 0.12)})`);
  portalCtx.fillStyle = veil;
  portalCtx.fillRect(0, 0, w, h);

  // Accelerating 3D starfield parallax streaks
  portalCtx.lineCap = 'round';
  const streakBoost = Math.pow(p, 1.4);
  for (let i = 0; i < portalStars.length; i += 1) {
    const s = portalStars[i];
    const dist = (s.radius * 0.42 + ease * s.depth * 0.95) * maxR;
    const tail = 3 + streakBoost * 56 * s.depth;
    const x1 = cx + Math.cos(s.angle) * Math.max(0, dist - tail);
    const y1 = cy + Math.sin(s.angle) * Math.max(0, dist - tail);
    const x2 = cx + Math.cos(s.angle) * dist;
    const y2 = cy + Math.sin(s.angle) * dist;
    const alpha = Math.min(0.92, p * (0.35 + s.depth * 0.45));
    portalCtx.strokeStyle = `rgba(${s.tint}, ${alpha})`;
    portalCtx.lineWidth = s.size;
    portalCtx.beginPath();
    portalCtx.moveTo(x1, y1);
    portalCtx.lineTo(x2, y2);
    portalCtx.stroke();
  }

  // Atmospheric cyan halo matching the real 3D Visualiser's Earth limb shader
  const earthR = Math.min(w, h) * (0.20 + ease * 0.14);
  const halo = portalCtx.createRadialGradient(cx, cy, earthR * 0.78, cx, cy, earthR * 1.42);
  halo.addColorStop(0, 'rgba(56, 217, 245, 0)');
  halo.addColorStop(0.55, `rgba(56, 217, 245, ${Math.min(0.42, p * 0.45)})`);
  halo.addColorStop(1, 'rgba(56, 217, 245, 0)');
  portalCtx.fillStyle = halo;
  portalCtx.beginPath();
  portalCtx.arc(cx, cy, earthR * 1.42, 0, Math.PI * 2);
  portalCtx.fill();

  // Orbital paths drawing in around Earth (Phase 2 -> Phase 3)
  if (p > 0.25) {
    const arcT = Math.min(1, (p - 0.25) / 0.65);
    const orbits = [
      { rx: 1.38, ry: 0.42, tilt: -0.34, color: '56,217,245', width: 1.6 },
      { rx: 1.56, ry: 0.58, tilt: 0.44, color: '245,158,11', width: 1.2 },
      { rx: 1.72, ry: 0.34, tilt: -0.10, color: '251,113,133', width: 1.0 }
    ];
    orbits.forEach((o, i) => {
      const start = -0.8 + i * 1.15 + arcT * 0.45;
      const sweep = Math.PI * 2 * arcT;
      portalCtx.save();
      portalCtx.translate(cx, cy);
      portalCtx.rotate(o.tilt);
      portalCtx.strokeStyle = `rgba(${o.color}, ${0.3 + arcT * 0.52})`;
      portalCtx.lineWidth = o.width;
      portalCtx.beginPath();
      portalCtx.ellipse(0, 0, earthR * o.rx, earthR * o.ry, 0, start, start + sweep);
      portalCtx.stroke();

      const mx = Math.cos(start + sweep) * earthR * o.rx;
      const my = Math.sin(start + sweep) * earthR * o.ry;
      portalCtx.fillStyle = `rgba(${o.color}, 0.96)`;
      portalCtx.beginPath();
      portalCtx.arc(mx, my, 3, 0, Math.PI * 2);
      portalCtx.fill();
      portalCtx.restore();
    });
  }

  // Foreground satellites flying past camera for strong physical depth
  if (p > 0.08 && p < 0.94) {
    portalSatellites.forEach((sat) => {
      const r = maxR * (sat.baseR + Math.pow(p, 1.55) * sat.speed * 0.82);
      const sx = cx + Math.cos(sat.angle + p * 0.16) * r;
      const sy = cy + Math.sin(sat.angle + p * 0.16) * r * 0.72;
      const sScale = sat.scale * (0.42 + p * 2.1);
      const alpha = Math.sin(Math.min(1, p / 0.92) * Math.PI) * 0.9;
      drawSatelliteSilhouette(portalCtx, sx, sy, sScale, sat.tilt + p * 0.18, alpha);
    });
  }
}

function getJourneyProgress() {
  if (!journeyStage) return 0;
  const maxScroll = Math.max(1, journeyStage.offsetHeight - window.innerHeight);
  return Math.min(1, Math.max(0, window.scrollY / maxScroll));
}

function updateScrollPortal() {
  scrollRaf = 0;
  if (shouldUseReducedMotion() || !journeyStage || !hero) return;

  const progress = getJourneyProgress();
  lastProgress = progress;

  const inPortal = progress > 0.02;
  hero.dataset.phase = inPortal ? 'portal' : 'loop';

  // If visitor scrolls before the timed intro finishes, cleanly settle it so it won't hijack scroll
  if (inPortal && !introSequenceCompleted) {
    showFinalSettledState();
  }
  if (inPortal) loadEarthFallbackNow();

  // Phase 1 (0.0 -> 0.22): seamless video-to-Earth handover & narrative text fade
  const handover = Math.min(1, Math.max(0, progress / 0.22));
  const textFade = Math.min(1, Math.max(0, progress / 0.16));

  if (heroContent) {
    heroContent.style.opacity = String(1 - textFade);
    heroContent.style.transform = `translate3d(0, ${(-textFade * 28).toFixed(1)}px, 0) scale(${(1 - textFade * 0.035).toFixed(3)})`;
  }
  if (heroScrim) {
    heroScrim.style.opacity = String(1 - handover * 0.72);
  }
  if (video) {
    const vOpacity = Math.max(0, 1 - handover);
    const vScale = 1 + handover * 0.08;
    video.style.opacity = hero.dataset.state === 'fallback' ? '0' : vOpacity.toFixed(3);
    video.style.transform = `translateZ(0) scale(${vScale.toFixed(3)})`;
    if (vOpacity <= 0.01 && !video.paused) {
      video.pause();
    } else if (vOpacity > 0.12 && video.paused && !document.hidden && hero.dataset.state === 'playing') {
      video.play().catch(() => {});
    }
  }

  // Earth base scales forward gently like approaching a planet
  if (earthLayer && inPortal) {
    const earthScale = 1 + Math.pow(progress, 1.25) * 0.38;
    earthLayer.style.transform = `translateZ(0) scale(${earthScale.toFixed(3)})`;
  } else if (earthLayer && progress <= 0.01) {
    earthLayer.style.transform = '';
  }

  // Portal canvas fades smoothly in after handover starts (skip GPU buffer allocation while at top)
  if (portalCanvas) {
    const canvasOpacity = Math.min(1, Math.max(0, (progress - 0.04) / 0.18));
    portalCanvas.style.opacity = canvasOpacity.toFixed(3);
    if (progress > 0.04) renderPortalFrame(progress);
  }

  // Quiet phase label & hairline progress bar
  if (portalProgressBar) {
    portalProgressBar.style.transform = `scaleX(${progress.toFixed(3)})`;
  }
  if (portalPhaseLabel) {
    if (progress < 0.34) portalPhaseLabel.textContent = 'Approach';
    else if (progress < 0.72) portalPhaseLabel.textContent = 'Orbital shell';
    else portalPhaseLabel.textContent = 'Entering Visualiser';
  }

  // Reset handover guard once user scrolls back near the very top
  if (progress <= 0.01) {
    portalHandoverDone = false;
  }

  // Phase 4: trigger seamless handover into the real 3D Visualiser
  if (!portalHandoverDone && progress >= 0.96) {
    portalHandoverDone = true;
    navigateWithTransition('/visualiser', 'visualiser', { preLaunched: true });
  }
}

function requestScrollUpdate() {
  if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollPortal);
}

// Event bindings
if (video) {
  video.addEventListener('playing', () => {
    clearWatchdog();
    setHeroState('playing');
    scheduleDeferredAssets();
  });
  video.addEventListener('error', () => setHeroState('fallback'));
}

const onVisibilityChange = () => {
  if (!video || shouldUseReducedMotion() || hero?.dataset.state === 'fallback') return;
  if (document.hidden) {
    if (!video.paused) video.pause();
  } else if (lastProgress < 0.2 && hero?.dataset.state === 'playing') {
    video.play().catch(() => {});
  }
};
document.addEventListener('visibilitychange', onVisibilityChange);

if (playIntroBtn) {
  playIntroBtn.addEventListener('click', () => {
    if (!video) return;
    video.muted = true;
    ensureLoopSource();
    video.play()
      .then(() => {
        setHeroState('playing');
        scheduleDeferredAssets();
      })
      .catch(() => setHeroState('fallback'));
  });
}

// Scroll cue initiates the smooth portal dive directly into the Visualiser
if (heroScrollCue) {
  heroScrollCue.addEventListener('click', (event) => {
    event.preventDefault();
    if (shouldUseReducedMotion()) {
      navigateWithTransition('/visualiser', 'visualiser');
      return;
    }
    portalHandoverDone = false;
    const maxScroll = Math.max(1, (journeyStage?.offsetHeight || window.innerHeight * 2) - window.innerHeight);
    window.scrollTo({ top: maxScroll, behavior: 'smooth' });
  });
}

const onReducedMotionChange = (event) => {
  if (event.matches) {
    if (video) video.pause();
    setHeroState('reduced');
    if (portalCanvas) portalCanvas.style.opacity = '0';
    showFinalSettledState();
  } else {
    void startLoopingVideo();
  }
};
if (reducedMotionQuery.addEventListener) reducedMotionQuery.addEventListener('change', onReducedMotionChange);
else if (reducedMotionQuery.addListener) reducedMotionQuery.addListener(onReducedMotionChange);

window.addEventListener('scroll', requestScrollUpdate, { passive: true });
window.addEventListener('resize', () => {
  if (lastProgress > 0.04) renderPortalFrame(lastProgress);
});

// Shared cinematic transition system across all modules
initOrbitalTransitions({
  page: 'home',
  onRestore: () => {
    // Coming back from /visualiser via Browser Back (bfcache): land calmly on settled final state
    portalHandoverDone = false;
    window.scrollTo(0, 0);
    showFinalSettledState();
    updateScrollPortal();
    if (!shouldUseReducedMotion() && video && hero?.dataset.state !== 'fallback') {
      video.play().catch(() => {});
    }
  }
});

// Handle browser Back/Forward return (even without bfcache) so visitors don't bounce back or rewatch the intro
const navEntry = performance.getEntriesByType?.('navigation')?.[0];
const returningHome = consumeReturningHomeFlag() || navEntry?.type === 'back_forward';
if (returningHome) {
  portalHandoverDone = false;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
}

// Start immediately on page entry
if (shouldUseReducedMotion()) {
  setHeroState('reduced');
  showFinalSettledState();
} else {
  setHeroState('initializing');
  void startLoopingVideo();
  if (returningHome) showFinalSettledState();
  else startIntroSequence();
}
updateScrollPortal();

window.addEventListener('pagehide', () => {
  clearWatchdog();
  clearIntroTimers();
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  window.removeEventListener('scroll', requestScrollUpdate);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  if (reducedMotionQuery.removeEventListener) reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
  else if (reducedMotionQuery.removeListener) reducedMotionQuery.removeListener(onReducedMotionChange);
});
