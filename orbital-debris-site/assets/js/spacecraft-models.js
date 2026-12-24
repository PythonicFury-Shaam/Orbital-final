import * as THREE from 'three';

/**
 * Procedural aerospace PBR spacecraft models & honest classification metadata.
 * Zero external asset dependencies (all albedo, bump, and roughness textures are
 * generated via HTML5 Canvas). All models are explicitly flagged as representative
 * visualisations rather than exact spacecraft CAD replicas.
 */

const MODEL_META = Object.freeze({
  station: {
    label: 'Modular Space Station',
    sublabel: 'Representative truss & solar-wing assembly',
    inspectDistance: 0.44,
    modelScale: 1.0,
    basis: 'Constellation = Space Stations'
  },
  comms_leo: {
    label: 'LEO Flat-Panel Comms Sat',
    sublabel: 'Representative planar bus & single solar wing',
    inspectDistance: 0.34,
    modelScale: 0.92,
    basis: 'LEO constellation / communications payload'
  },
  comms: {
    label: 'Communications Satellite',
    sublabel: 'Representative 3-axis bus, dual wings & reflectors',
    inspectDistance: 0.40,
    modelScale: 0.96,
    basis: 'Communications payload classification'
  },
  navigation: {
    label: 'Navigation Satellite (GNSS)',
    sublabel: 'Representative bus & nadir L-band antenna deck',
    inspectDistance: 0.38,
    modelScale: 0.95,
    basis: 'GNSS constellation / navigation payload'
  },
  earth_obs: {
    label: 'Earth Observation / Science',
    sublabel: 'Representative bus & optical payload baffle',
    inspectDistance: 0.38,
    modelScale: 0.95,
    basis: 'Earth Obs / Science / Weather classification'
  },
  rocket_body: {
    label: 'Rocket Stage / Upper Body',
    sublabel: 'Representative propellant tank & bell nozzle',
    inspectDistance: 0.38,
    modelScale: 0.96,
    basis: 'Object type = ROCKET BODY'
  },
  debris: {
    label: 'Fragmented Debris',
    sublabel: 'Representative irregular hull fragment',
    inspectDistance: 0.30,
    modelScale: 0.90,
    basis: 'Object type = DEBRIS / UNCLASSIFIED'
  }
});

function formatDimsText(dims) {
  if (!dims || typeof dims !== 'object') return null;
  const parts = [];
  if (Number.isFinite(dims.l) && dims.l > 0) parts.push(`${dims.l.toFixed(1)} m L`);
  if (Number.isFinite(dims.d) && dims.d > 0) parts.push(`${dims.d.toFixed(1)} m Ø`);
  if (Number.isFinite(dims.s) && dims.s > 0 && (!dims.d || Math.abs(dims.s - dims.d) > 0.05)) {
    parts.push(`${dims.s.toFixed(1)} m span`);
  }
  if (dims.shape) parts.push(String(dims.shape));
  if (dims.mass !== null && dims.mass !== undefined && String(dims.mass).trim()) {
    const m = Number(dims.mass);
    parts.push(Number.isFinite(m) && m > 0 ? `${Math.round(m).toLocaleString()} kg` : `${dims.mass}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

const VERIFIED_STATION_IDS = new Set([
  '25544', // ISS (ZARYA)
  '48274', // CSS (TIANHE)
  '53239', // WENTIAN
  '54216'  // MENGTIAN
]);
const NON_STATION_IDS = new Set([
  '8709' // UME (ISS) — JAXA Ionosphere Sounding Satellite, NOT the International Space Station
]);
const NON_STATION_TOKEN_RE = /\b(?:DEB|DEBRIS|R\/B|ROCKET BODY|FRAG|ADAPTER|SHROUD|TOOLBAG|COVER|PANEL)\b/i;
const EXACT_STATION_NAME_RE = /^(?:INTERNATIONAL\s+SPACE\s+STATION(?:\s*\(ISS\))?|ISS(?:\s*\((?:ZARYA|NAUKA|PIRS|POISK|RASSVET)\))?|ZARYA|TIANGONG(?:[- ]?\d+)?|TIANHE|WENTIAN|MENGTIAN|CSS\s*\((?:TIANHE|WENTIAN|MENGTIAN)\))$/i;

function isSpaceStationObject(object) {
  const type = String(object?.objectType || '').toUpperCase();
  if (type === 'DEBRIS' || type === 'ROCKET BODY' || type === 'UNCLASSIFIED') return false;
  const name = String(object?.name || '').trim();
  const idNorm = String(object?.id ?? '').trim().replace(/^0+(?=\d)/, '');
  if (idNorm && NON_STATION_IDS.has(idNorm)) return false;
  if (idNorm && VERIFIED_STATION_IDS.has(idNorm)) return true;
  if (NON_STATION_TOKEN_RE.test(name)) return false;
  if (EXACT_STATION_NAME_RE.test(name)) return true;
  const constellation = String(object?.constellation || '').trim();
  if (constellation === 'Space Stations' && !/\bUME\b/i.test(name)) return true;
  return false;
}

export function classifySpacecraftModel(object) {
  const type = String(object?.objectType || '').toUpperCase();
  const constellation = String(object?.constellation || '');
  const category = String(object?.category || '');
  const name = String(object?.name || '');
  const regime = String(object?.regime || '');

  let key = 'comms';
  if (type === 'DEBRIS' || type === 'UNCLASSIFIED') {
    key = 'debris';
  } else if (type === 'ROCKET BODY') {
    key = 'rocket_body';
  } else if (isSpaceStationObject(object)) {
    key = 'station';
  } else if (['GPS', 'Galileo', 'GLONASS', 'BeiDou'].includes(constellation) || /navigation|gnss|navstar/i.test(`${category} ${name}`)) {
    key = 'navigation';
  } else if (/earth obs|science|weather|landsat|sentinel|terra|aqua|noaa|goes|meteosat|icesat|grace|hubble|swot/i.test(`${category} ${name}`)) {
    key = 'earth_obs';
  } else if (constellation === 'Starlink' || (constellation === 'OneWeb' && regime === 'LEO')) {
    key = 'comms_leo';
  } else if (/comm|iridium|intelsat|ses|eutelsat|telesat|viasat|inmarsat|globalstar|kuiper|orbcomm/i.test(`${category} ${constellation} ${name}`)) {
    key = 'comms';
  } else if (regime === 'LEO') {
    key = 'earth_obs';
  }

  const meta = MODEL_META[key];
  const realDims = formatDimsText(object?.dims);
  return {
    modelClass: key,
    label: meta.label,
    sublabel: meta.sublabel,
    inspectDistance: meta.inspectDistance,
    modelScale: meta.modelScale,
    basis: meta.basis,
    dimensionsText: realDims || 'Unavailable in catalogue',
    hasRealDimensions: Boolean(realDims),
    isRepresentative: true,
    caveat: 'Representative 3D model · not exact geometry or scale'
  };
}

function hashSeed(input) {
  const s = String(input || '0');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeSolarTexture(anisotropy = 4, tint = 'blue') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  // Deep photovoltaic substrate
  ctx.fillStyle = tint === 'gold' ? '#2c1e0c' : '#081833';
  ctx.fillRect(0, 0, 256, 128);

  const cols = 8;
  const rows = 4;
  const cw = 256 / cols;
  const ch = 128 / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const shade = ((r * 7 + c * 13) % 5) * 4;
      const g = ctx.createLinearGradient(c * cw, r * ch, (c + 1) * cw, (r + 1) * ch);
      if (tint === 'gold') {
        g.addColorStop(0, `rgb(${112 + shade}, ${76 + shade}, ${28})`);
        g.addColorStop(1, `rgb(${78 + shade}, ${52 + shade}, ${16})`);
      } else {
        g.addColorStop(0, `rgb(${18 + shade}, ${44 + shade}, ${96 + shade * 2})`);
        g.addColorStop(1, `rgb(${10 + shade}, ${26 + shade}, ${62 + shade})`);
      }
      ctx.fillStyle = g;
      ctx.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);

      // Subtle micro-finger traces inside each silicon cell
      ctx.fillStyle = tint === 'gold' ? 'rgba(255,215,130,0.18)' : 'rgba(145,195,255,0.16)';
      for (let f = 5; f < cw - 4; f += 6) {
        ctx.fillRect(c * cw + f, r * ch + 2, 1, ch - 4);
      }
    }
  }

  // Silver inter-cell busbars
  ctx.fillStyle = tint === 'gold' ? 'rgba(220,185,120,0.65)' : 'rgba(190,210,235,0.65)';
  for (let r = 0; r <= rows; r += 1) {
    ctx.fillRect(0, r * ch - 1, 256, 2);
  }
  for (let c = 0; c <= cols; c += 1) {
    ctx.fillRect(c * cw - 1, 0, 2, 128);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function makeKaptonTextures(anisotropy = 4) {
  const albedo = document.createElement('canvas');
  albedo.width = 256;
  albedo.height = 256;
  const ctxA = albedo.getContext('2d');

  const bump = document.createElement('canvas');
  bump.width = 256;
  bump.height = 256;
  const ctxB = bump.getContext('2d');

  const rng = makeRng(0x4a7b2d19);
  ctxA.fillStyle = '#c8922d';
  ctxA.fillRect(0, 0, 256, 256);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, 256, 256);

  // Faceted crinkled foil triangles
  for (let i = 0; i < 420; i += 1) {
    const cx = rng() * 256;
    const cy = rng() * 256;
    const sz = 10 + rng() * 26;
    const ang = rng() * Math.PI * 2;
    const x1 = cx + Math.cos(ang) * sz;
    const y1 = cy + Math.sin(ang) * sz;
    const x2 = cx + Math.cos(ang + 2.1) * sz * (0.6 + rng() * 0.6);
    const y2 = cy + Math.sin(ang + 2.1) * sz * (0.6 + rng() * 0.6);

    const lum = 0.72 + rng() * 0.56;
    const r = Math.min(255, Math.round(198 * lum));
    const g = Math.min(255, Math.round(142 * lum));
    const b = Math.min(255, Math.round(38 * lum));
    ctxA.fillStyle = `rgba(${r},${g},${b},0.65)`;
    ctxA.beginPath();
    ctxA.moveTo(cx, cy);
    ctxA.lineTo(x1, y1);
    ctxA.lineTo(x2, y2);
    ctxA.closePath();
    ctxA.fill();

    const bv = Math.round(40 + rng() * 190);
    ctxB.fillStyle = `rgba(${bv},${bv},${bv},0.62)`;
    ctxB.beginPath();
    ctxB.moveTo(cx, cy);
    ctxB.lineTo(x1, y1);
    ctxB.lineTo(x2, y2);
    ctxB.closePath();
    ctxB.fill();
  }

  // Seam tape grid lines
  ctxA.strokeStyle = 'rgba(120,76,14,0.45)';
  ctxA.lineWidth = 2;
  for (let p = 64; p < 256; p += 64) {
    ctxA.beginPath(); ctxA.moveTo(p, 0); ctxA.lineTo(p, 256); ctxA.stroke();
    ctxA.beginPath(); ctxA.moveTo(0, p); ctxA.lineTo(256, p); ctxA.stroke();
  }

  const albedoTex = new THREE.CanvasTexture(albedo);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.RepeatWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.anisotropy = anisotropy;

  const bumpTex = new THREE.CanvasTexture(bump);
  bumpTex.colorSpace = THREE.NoColorSpace;
  bumpTex.wrapS = THREE.RepeatWrapping;
  bumpTex.wrapT = THREE.RepeatWrapping;
  bumpTex.anisotropy = anisotropy;

  return { albedoTex, bumpTex };
}

function makePanelMetalTexture(anisotropy = 4, baseHex = '#d5dde6', seamHex = '#8a99ab') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  const rng = makeRng(0x91e513);
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(15,23,42,0.035)';
    ctx.fillRect(0, y, 256, 1);
  }
  ctx.strokeStyle = seamHex;
  ctx.lineWidth = 2;
  for (let p = 64; p <= 256; p += 64) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(256, p); ctx.stroke();
  }
  // Tiny fasteners
  ctx.fillStyle = seamHex;
  for (let y = 8; y < 256; y += 64) {
    for (let x = 8; x < 256; x += 64) {
      ctx.fillRect(x, y, 2.5, 2.5);
      ctx.fillRect(x + 48, y, 2.5, 2.5);
      ctx.fillRect(x, y + 48, 2.5, 2.5);
      ctx.fillRect(x + 48, y + 48, 2.5, 2.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Shared material library created once per WebGL renderer and disposed cleanly
 * on scene teardown (never reallocates CanvasTextures on each satellite click).
 */
export function createSpacecraftLibrary(maxAnisotropy = 4) {
  const solarBlueTex = makeSolarTexture(maxAnisotropy, 'blue');
  const solarGoldTex = makeSolarTexture(maxAnisotropy, 'gold');
  const kapton = makeKaptonTextures(maxAnisotropy);
  const hullTex = makePanelMetalTexture(maxAnisotropy, '#d8e0e8', '#7d8da1');
  const rocketTex = makePanelMetalTexture(maxAnisotropy, '#e4e8ec', '#6b7785');

  const materials = {
    hullWhite: new THREE.MeshStandardMaterial({
      color: 0xeaf0f6,
      map: hullTex,
      metalness: 0.28,
      roughness: 0.56
    }),
    brushedAl: new THREE.MeshStandardMaterial({
      color: 0xbac4d0,
      map: hullTex,
      metalness: 0.86,
      roughness: 0.28
    }),
    darkTruss: new THREE.MeshStandardMaterial({
      color: 0x3b4554,
      metalness: 0.82,
      roughness: 0.42
    }),
    kaptonGold: new THREE.MeshStandardMaterial({
      color: 0xf4c45d,
      map: kapton.albedoTex,
      bumpMap: kapton.bumpTex,
      bumpScale: 0.0022,
      metalness: 0.92,
      roughness: 0.24
    }),
    kaptonSilver: new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      bumpMap: kapton.bumpTex,
      bumpScale: 0.0018,
      metalness: 0.88,
      roughness: 0.26
    }),
    radiator: new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.14,
      roughness: 0.62
    }),
    solarBlue: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: solarBlueTex,
      metalness: 0.58,
      roughness: 0.20,
      side: THREE.DoubleSide
    }),
    solarGold: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: solarGoldTex,
      metalness: 0.64,
      roughness: 0.22,
      side: THREE.DoubleSide
    }),
    dishWhite: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.22,
      roughness: 0.46,
      side: THREE.DoubleSide
    }),
    nozzleTitanium: new THREE.MeshStandardMaterial({
      color: 0x454e5d,
      metalness: 0.92,
      roughness: 0.30,
      side: THREE.DoubleSide
    }),
    opticsGlass: new THREE.MeshPhysicalMaterial({
      color: 0x0b2545,
      metalness: 0.1,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 1.0
    }),
    rocketHull: new THREE.MeshStandardMaterial({
      color: 0xe2e6eb,
      map: rocketTex,
      metalness: 0.52,
      roughness: 0.38
    }),
    rocketBand: new THREE.MeshStandardMaterial({
      color: 0x343c49,
      metalness: 0.68,
      roughness: 0.46
    }),
    debrisDark: new THREE.MeshStandardMaterial({
      color: 0x626e7e,
      bumpMap: kapton.bumpTex,
      bumpScale: 0.0024,
      metalness: 0.78,
      roughness: 0.48,
      flatShading: true
    }),
    debrisFoil: new THREE.MeshStandardMaterial({
      color: 0xa48c58,
      bumpMap: kapton.bumpTex,
      bumpScale: 0.003,
      metalness: 0.85,
      roughness: 0.34,
      flatShading: true,
      side: THREE.DoubleSide
    })
  };

  function makeSolarWing(length, width, useGold = false) {
    const wing = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.0028, width * 0.08),
      materials.darkTruss
    );
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.0018, width),
      useGold ? materials.solarGold : materials.solarBlue
    );
    const tip = new THREE.Mesh(
      new THREE.BoxGeometry(0.004, 0.0034, width * 1.03),
      materials.brushedAl
    );
    tip.position.x = length * 0.5;
    wing.add(panel, frame, tip);
    return wing;
  }

  function makeParabolicDish(radius = 0.022, depth = 0.007) {
    const group = new THREE.Group();
    const pts = [];
    for (let i = 0; i <= 8; i += 1) {
      const t = i / 8;
      pts.push(new THREE.Vector2(t * radius, t * t * depth));
    }
    const dish = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), materials.dishWhite);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(radius, radius * 0.045, 6, 20),
      materials.brushedAl
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = depth;
    const feedPole = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.035, radius * 0.05, depth * 2.5, 6),
      materials.darkTruss
    );
    feedPole.position.y = depth * 1.25;
    const feedHead = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.14, radius * 0.08, depth * 0.55, 8),
      materials.kaptonGold
    );
    feedHead.position.y = depth * 2.4;
    group.add(dish, rim, feedPole, feedHead);
    return group;
  }

  function buildStationModel() {
    const g = new THREE.Group();
    // Integrated central truss spine
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.011, 0.011), materials.brushedAl);
    g.add(truss);
    // Truss cross-segment bays
    for (let x = -0.105; x <= 0.105; x += 0.03) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.014, 0.014), materials.darkTruss);
      rib.position.x = x;
      g.add(rib);
    }

    // Pressurized core modules along Z axis
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.115, 16), materials.hullWhite);
    core.rotation.x = Math.PI / 2;
    g.add(core);
    const aftModule = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.010, 0.034, 14), materials.hullWhite);
    aftModule.rotation.x = Math.PI / 2;
    aftModule.position.z = -0.072;
    g.add(aftModule);

    // Docking collars
    [-0.025, 0.022, 0.058].forEach((zPos) => {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.005, 14), materials.darkTruss);
      ring.rotation.x = Math.PI / 2;
      ring.position.z = zPos;
      g.add(ring);
    });

    // Cross science labs (Columbus / Kibo style)
    const crossLab = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.072, 14), materials.hullWhite);
    crossLab.rotation.z = Math.PI / 2;
    crossLab.position.set(0, -0.003, 0.032);
    g.add(crossLab);

    // Exposed facility & cupola nadir node
    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.008, 0.008, 8), materials.darkTruss);
    cupola.position.set(0, -0.013, 0.006);
    g.add(cupola);

    // 4 twin starboard/port photovoltaic wings (8 blankets total)
    [-0.106, -0.078, 0.078, 0.106].forEach((xPos) => {
      [-1, 1].forEach((dir) => {
        const wing = makeSolarWing(0.082, 0.021, true);
        wing.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        wing.position.set(xPos, 0, dir * 0.049);
        g.add(wing);
      });
    });

    // White thermal control radiator arrays
    [-0.034, 0.034].forEach((xPos) => {
      const rad = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.0014, 0.056), materials.radiator);
      rad.position.set(xPos, 0.006, -0.036);
      g.add(rad);
    });

    // Small Russian segment side solar panels
    const aftSolarL = makeSolarWing(0.036, 0.011, false);
    aftSolarL.position.set(-0.026, 0, -0.068);
    const aftSolarR = makeSolarWing(0.036, 0.011, false);
    aftSolarR.position.set(0.026, 0, -0.068);
    g.add(aftSolarL, aftSolarR);

    return g;
  }

  function buildCommsLeoModel() {
    const g = new THREE.Group();
    // Flat-panel chassis (Starlink/planar LEO comms style)
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.006, 0.042), materials.darkTruss);
    g.add(chassis);
    const topDeck = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.0025, 0.038), materials.brushedAl);
    topDeck.position.y = 0.004;
    g.add(topDeck);

    // Nadir phased-array antenna faces
    [-0.018, 0.018].forEach((xPos) => {
      const arr = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.002, 0.026), materials.radiator);
      arr.position.set(xPos, -0.0038, 0);
      g.add(arr);
    });

    // Single deployed high-aspect solar wing angled gently from chassis edge
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.032, 8), materials.brushedAl);
    hinge.rotation.x = Math.PI / 2;
    hinge.position.set(-0.038, 0.006, 0);
    g.add(hinge);

    const wing = makeSolarWing(0.145, 0.040, false);
    wing.position.set(-0.108, 0.026, 0);
    wing.rotation.z = -0.26;
    g.add(wing);

    // Compact Hall-effect ion thruster housing
    const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0055, 0.006, 10), materials.nozzleTitanium);
    thruster.rotation.z = Math.PI / 2;
    thruster.position.set(0.038, 0.001, 0);
    g.add(thruster);

    return g;
  }

  function buildCommsModel() {
    const g = new THREE.Group();
    // 3-axis gold Kapton MLI main bus
    const bus = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.050, 0.044), materials.kaptonGold);
    g.add(bus);
    // White thermal radiator panels on North/South faces
    [-0.0255, 0.0255].forEach((yPos) => {
      const rad = new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.0025, 0.036), materials.radiator);
      rad.position.y = yPos;
      g.add(rad);
    });
    // Solar array drive masts + dual multi-segment wings
    [-1, 1].forEach((dir) => {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.020, 8), materials.brushedAl);
      mast.rotation.z = Math.PI / 2;
      mast.position.x = dir * 0.034;
      g.add(mast);

      const wing = makeSolarWing(0.095, 0.034, false);
      wing.position.x = dir * 0.090;
      g.add(wing);
    });

    // Dual offset parabolic communications reflector dishes
    const dishL = makeParabolicDish(0.022, 0.006);
    dishL.rotation.x = Math.PI / 2;
    dishL.rotation.z = 0.25;
    dishL.position.set(-0.016, 0.008, 0.030);
    const dishR = makeParabolicDish(0.019, 0.0055);
    dishR.rotation.x = Math.PI / 2;
    dishR.rotation.z = -0.25;
    dishR.position.set(0.016, 0.008, 0.029);
    g.add(dishL, dishR);

    // Apogee kick nozzle (aft)
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.010, 0.018, 16, 1, true), materials.nozzleTitanium);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.z = -0.030;
    g.add(nozzle);

    // Omni telemetry whip
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0014, 0.028, 6), materials.brushedAl);
    whip.rotation.x = Math.PI / 2;
    whip.position.set(0, 0.022, 0.032);
    g.add(whip);

    return g;
  }

  function buildNavigationModel() {
    const g = new THREE.Group();
    // Octagonal GNSS spacecraft bus
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.048, 8), materials.kaptonGold);
    g.add(bus);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0285, 0.0285, 0.005, 8), materials.brushedAl);
    collar.position.y = -0.021;
    g.add(collar);

    // Distinctive nadir L-band helical/phased-array antenna deck
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.026, 0.004, 16), materials.hullWhite);
    deck.position.y = -0.026;
    g.add(deck);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const helix = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0032, 0.012, 8), materials.brushedAl);
      helix.position.set(Math.cos(a) * 0.015, -0.032, Math.sin(a) * 0.015);
      g.add(helix);
    }
    const centerElem = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.005, 0.011, 10), materials.darkTruss);
    centerElem.position.y = -0.031;
    g.add(centerElem);

    // Dual high-aspect solar wings
    [-1, 1].forEach((dir) => {
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.018, 8), materials.darkTruss);
      boom.rotation.z = Math.PI / 2;
      boom.position.x = dir * 0.034;
      g.add(boom);
      const wing = makeSolarWing(0.088, 0.026, false);
      wing.position.x = dir * 0.084;
      g.add(wing);
    });

    // Laser retroreflector panel
    const lrr = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.0025, 0.012), materials.kaptonSilver);
    lrr.position.set(0.014, -0.0285, 0.010);
    g.add(lrr);

    return g;
  }

  function buildEarthObsModel() {
    const g = new THREE.Group();
    // Main bus structure
    const bus = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.068, 6), materials.kaptonSilver);
    bus.rotation.z = Math.PI / 2;
    g.add(bus);
    // Thermal MLI belly section
    const mliTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.0262, 0.0262, 0.028, 6), materials.kaptonGold);
    mliTrim.rotation.z = Math.PI / 2;
    mliTrim.position.x = 0.012;
    g.add(mliTrim);

    // Prominent optical payload telescope baffle & sapphire aperture glass
    const baffle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.017, 0.042, 18), materials.darkTruss);
    baffle.rotation.z = Math.PI / 2;
    baffle.position.set(-0.046, 0.005, 0);
    g.add(baffle);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.013, 18), materials.opticsGlass);
    lens.rotation.y = -Math.PI / 2;
    lens.position.set(-0.0672, 0.005, 0);
    g.add(lens);
    const hoodRim = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.0018, 6, 18), materials.brushedAl);
    hoodRim.rotation.y = Math.PI / 2;
    hoodRim.position.set(-0.067, 0.005, 0);
    g.add(hoodRim);

    // Nadir instrument/radiometer box
    const inst = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.014, 0.028), materials.hullWhite);
    inst.position.set(0.006, -0.026, 0);
    g.add(inst);

    // Asymmetric canted solar wing
    const wing = makeSolarWing(0.112, 0.034, false);
    wing.rotation.y = Math.PI / 2;
    wing.position.set(0.012, 0.002, 0.078);
    g.add(wing);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.022, 8), materials.brushedAl);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0.012, 0.002, 0.022);
    g.add(boom);

    // X-band downlink dish
    const xDish = makeParabolicDish(0.011, 0.0035);
    xDish.position.set(0.022, -0.036, 0.012);
    xDish.rotation.x = Math.PI;
    g.add(xDish);

    // Star-tracker optical hoods
    const st = new THREE.Mesh(new THREE.ConeGeometry(0.0042, 0.010, 8, 1, true), materials.darkTruss);
    st.position.set(-0.018, 0.026, -0.010);
    st.rotation.z = 0.45;
    g.add(st);

    return g;
  }

  function buildRocketBodyModel() {
    const g = new THREE.Group();
    // Main cylindrical cryogenic/propellant tank (NO solar panels)
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.112, 22), materials.rocketHull);
    g.add(tank);

    // Upper hemispherical payload adapter bulkhead & interstage skirt
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      materials.rocketHull
    );
    dome.position.y = 0.056;
    g.add(dome);
    const adapter = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.020, 18), materials.rocketBand);
    adapter.position.y = 0.078;
    g.add(adapter);

    // Structural dark interstage & tank-rib bands
    [-0.044, -0.002, 0.038].forEach((yPos) => {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0268, 0.0268, 0.008, 22), materials.rocketBand);
      band.position.y = yPos;
      g.add(band);
    });

    // External umbilical raceway strip
    const raceway = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.104, 0.0045), materials.brushedAl);
    raceway.position.set(0, 0.0, 0.027);
    g.add(raceway);

    // Engine gimbal ring + contoured LatheGeometry bell nozzle
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.017, 0.016, 18), materials.darkTruss);
    skirt.position.y = -0.064;
    g.add(skirt);

    const bellPts = [
      new THREE.Vector2(0.006, 0.0),
      new THREE.Vector2(0.009, -0.008),
      new THREE.Vector2(0.015, -0.022),
      new THREE.Vector2(0.020, -0.038),
      new THREE.Vector2(0.022, -0.046)
    ];
    const nozzle = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 20), materials.nozzleTitanium);
    nozzle.position.y = -0.068;
    g.add(nozzle);

    return g;
  }

  function buildDebrisModel(object) {
    const g = new THREE.Group();
    const rng = makeRng(hashSeed(object?.id || object?.name || 'debris'));
    const variant = Math.floor(rng() * 3);

    if (variant === 0) {
      // Irregular jagged hull shard
      const geom = new THREE.IcosahedronGeometry(0.032, 1);
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const scale = 0.52 + 0.72 * Math.abs(Math.sin(vx * 71 + vy * 53 + vz * 39 + rng() * 0.6));
        pos.setXYZ(i, vx * scale * 1.25, vy * scale * 0.68, vz * scale * 0.92);
      }
      geom.computeVertexNormals();
      g.add(new THREE.Mesh(geom, materials.debrisDark));
    } else if (variant === 1) {
      // Twisted bent metal sheet / fairing fragment
      const geom = new THREE.PlaneGeometry(0.062, 0.042, 4, 3);
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        pos.setZ(i, Math.sin(x * 45) * 0.008 + Math.cos(y * 65) * 0.005 + (rng() - 0.5) * 0.004);
      }
      geom.computeVertexNormals();
      g.add(new THREE.Mesh(geom, materials.debrisFoil));
    } else {
      // Torn bracket / strut cluster
      const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.022, 0), materials.debrisDark);
      core.scale.set(1.2, 0.6, 0.9);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.004, 0.018), materials.debrisFoil);
      plate.rotation.set(0.35, 0.4, 0.25);
      plate.position.set(0.012, 0.006, 0);
      g.add(core, plate);
    }
    return g;
  }

  function buildModel(object) {
    const info = classifySpacecraftModel(object);
    let modelGroup;
    switch (info.modelClass) {
      case 'station': modelGroup = buildStationModel(); break;
      case 'comms_leo': modelGroup = buildCommsLeoModel(); break;
      case 'comms': modelGroup = buildCommsModel(); break;
      case 'navigation': modelGroup = buildNavigationModel(); break;
      case 'earth_obs': modelGroup = buildEarthObsModel(); break;
      case 'rocket_body': modelGroup = buildRocketBodyModel(); break;
      default: modelGroup = buildDebrisModel(object); break;
    }
    modelGroup.scale.setScalar(info.modelScale);
    modelGroup.userData.modelInfo = info;
    return { group: modelGroup, info };
  }

  function dispose() {
    Object.values(materials).forEach((m) => m.dispose());
    solarBlueTex.dispose();
    solarGoldTex.dispose();
    kapton.albedoTex.dispose();
    kapton.bumpTex.dispose();
    hullTex.dispose();
    rocketTex.dispose();
  }

  return { buildModel, classifySpacecraftModel, dispose };
}
