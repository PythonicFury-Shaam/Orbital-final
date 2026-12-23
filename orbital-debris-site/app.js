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
const topbar = $('topbar');
const heroContent = $('heroContent');
const heroScrim = $('heroScrim');
const portalStatus = $('portalStatus');
const portalPhaseLabel = $('portalPhaseLabel');
const portalProgressBar = $('portalProgressBar');
const heroScrollCue = $('heroScrollCue');
const playIntroBtn = $('playIntroBtn');

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const mobileQuery = window.matchMedia('(max-width: 720px)');

let currentVideoSrc = window.__ORBITAL_VIDEO_SRC || '';
let portalHandoverDone = false;
let scrollRaf = 0;
let lastProgress = 0;
let loadWatchdog = 0;
let deferredAssetsLoaded = false;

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
  // Solar panels
  c.fillStyle = '#183f66';
  c.strokeStyle = 'rgba(124, 228, 250, 0.78)';
  c.lineWidth = Math.max(0.8, 0.9 * scale * 0.45);
  c.fillRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(-w * 0.5 - wing - 3 * scale, -h * 0.75, wing, h * 1.5);
  c.fillRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  c.strokeRect(w * 0.5 + 3 * scale, -h * 0.75, wing, h * 1.5);
  // Core bus
  c.fillStyle = '#c8d6e3';
  c.fillRect(-w * 0.5, -h * 0.85, w, h * 1.7);
  // Subtle panel specular glint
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
  halo.addColorStop(0, `rgba(56, 217, 245, 0)`);
  halo.addColorStop(0.55, `rgba(56, 217, 245, ${Math.min(0.42, p * 0.45)})`);
  halo.addColorStop(1, `rgba(56, 217, 245, 0)`);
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
  const scrollY = window.scrollY;
  if (topbar) topbar.classList.toggle('is-scrolled', scrollY > 36);

  if (shouldUseReducedMotion() || !journeyStage || !hero) return;

  const progress = getJourneyProgress();
  lastProgress = progress;

  const inPortal = progress > 0.02;
  hero.dataset.phase = inPortal ? 'portal' : 'loop';
  if (inPortal) loadEarthFallbackNow();

  // Phase 1 (0.0 -> 0.22): seamless video-to-Earth handover & hero text recession
  const handover = Math.min(1, Math.max(0, progress / 0.22));
  const textFade = Math.min(1, Math.max(0, progress / 0.18));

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
      .then(() => setHeroState('playing'))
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
    // Coming back from /visualiser via Browser Back (bfcache): cleanly reset to looping hero!
    portalHandoverDone = false;
    window.scrollTo(0, 0);
    updateScrollPortal();
    if (!shouldUseReducedMotion() && video && hero?.dataset.state !== 'fallback') {
      video.play().catch(() => {});
    }
  }
});

// Handle browser Back/Forward return (even without bfcache) so we never bounce immediately back to /visualiser
const navEntry = performance.getEntriesByType?.('navigation')?.[0];
if (consumeReturningHomeFlag() || navEntry?.type === 'back_forward') {
  portalHandoverDone = false;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);
}

// Start immediately on page entry
if (shouldUseReducedMotion()) {
  setHeroState('reduced');
} else {
  setHeroState('initializing');
  void startLoopingVideo();
}
updateScrollPortal();

window.addEventListener('pagehide', () => {
  clearWatchdog();
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  window.removeEventListener('scroll', requestScrollUpdate);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  if (reducedMotionQuery.removeEventListener) reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
  else if (reducedMotionQuery.removeListener) reducedMotionQuery.removeListener(onReducedMotionChange);
});

// Preserved chapter dialogs, mobile menu, smooth anchor scroll, and illustrative 3D simulation
const simulationDialog = $('simulation');
let simulationControllerPromise = null;
async function openIllustrativeSimulation() {
  try {
    if (!simulationControllerPromise) simulationControllerPromise = createIllustrativeSimulation();
    const controller = await simulationControllerPromise;
    if (simulationDialog.open) {
      controller.resize();
      controller.start();
    }
  } catch (error) {
    simulationControllerPromise = null;
    $('simStatus').textContent = 'ILLUSTRATIVE 3D VIEW UNAVAILABLE — WEBGL COULD NOT BE INITIALISED.';
    console.error('Unable to initialize the illustrative 3D simulation:', error);
  }
}

document.querySelectorAll('[data-chapter-target]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const dialog = $(link.dataset.chapterTarget);
    if (!dialog) return;
    const openDialog = link.closest('dialog');
    if (openDialog) openDialog.close();
    dialog.showModal();
    document.querySelector('.topbar nav').classList.remove('open');
    $('menuBtn').setAttribute('aria-expanded', 'false');
    requestAnimationFrame(() => {
      if (dialog === simulationDialog) void openIllustrativeSimulation();
    });
  });
});

document.querySelectorAll('.dialog-close').forEach((button) => {
  button.addEventListener('click', () => button.closest('dialog').close());
});
document.querySelectorAll('.chapter-dialog').forEach((dialog) => {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
});
document.querySelectorAll('a[href="#home"]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const openDialog = link.closest('dialog');
    if (openDialog) openDialog.close();
    portalHandoverDone = false;
    history.replaceState(null, '', '#home');
    window.scrollTo({ top: 0, behavior: shouldUseReducedMotion() ? 'auto' : 'smooth' });
  });
});

$('menuBtn').addEventListener('click', () => {
  const nav = document.querySelector('.topbar nav');
  const open = nav.classList.toggle('open');
  $('menuBtn').setAttribute('aria-expanded', String(open));
});
document.querySelectorAll('.topbar nav a').forEach((a) => {
  a.addEventListener('click', () => {
    document.querySelector('.topbar nav').classList.remove('open');
    $('menuBtn').setAttribute('aria-expanded', 'false');
  });
});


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
