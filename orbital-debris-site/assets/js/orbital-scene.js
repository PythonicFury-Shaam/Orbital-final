import * as THREE from 'three';
import {
  EARTH_RADIUS_KM,
  greenwichMeanSiderealTime,
  sunDirectionEci,
  propagatePositionAtSec,
  propagateOrbitSamples,
  propagateObject,
  orbitalPeriodSeconds,
  stateToElements
} from './orbital-core.js';
import { createSpacecraftLibrary, classifySpacecraftModel } from './spacecraft-models.js';

export const WORLD_SCALE = 1.68 / EARTH_RADIUS_KM;

function createFallbackEarthTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const ocean = ctx.createLinearGradient(0, 0, 0, 512);
  ocean.addColorStop(0, '#1e4b6e');
  ocean.addColorStop(0.5, '#174f78');
  ocean.addColorStop(1, '#10314f');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, 1024, 512);

  ctx.fillStyle = 'rgba(220, 234, 245, 0.72)';
  ctx.fillRect(0, 0, 1024, 26);
  ctx.fillRect(0, 482, 1024, 30);

  ctx.fillStyle = '#4a725e';
  const continents = [
    [[110, 100], [175, 58], [260, 78], [290, 135], [238, 178], [195, 235], [140, 204], [105, 150]],
    [[270, 250], [332, 282], [350, 362], [316, 448], [275, 390], [258, 316]],
    [[455, 98], [515, 68], [575, 86], [620, 132], [595, 182], [545, 168], [510, 218], [468, 182]],
    [[570, 232], [635, 216], [680, 260], [662, 336], [615, 392], [578, 332]],
    [[698, 92], [788, 62], [880, 108], [858, 168], [782, 184], [728, 145]],
    [[820, 282], [892, 260], [944, 306], [916, 366], [850, 352]]
  ];
  continents.forEach((poly) => {
    ctx.beginPath();
    poly.forEach((point, index) => (index ? ctx.lineTo(...point) : ctx.moveTo(...point)));
    ctx.closePath();
    ctx.fill();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createSolidTexture(r, g, b, a = 255) {
  const data = new Uint8Array([r, g, b, a]);
  const texture = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function fitTextureToLimit(texture, maxSize) {
  const image = texture.image;
  if (!image || !image.width || !image.height || !maxSize) return texture;
  if (image.width <= maxSize && image.height <= maxSize) return texture;
  const scale = Math.min(maxSize / image.width, maxSize / image.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(image.width * scale));
  canvas.height = Math.max(1, Math.floor(image.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return texture;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
  return texture;
}

function createStarSpriteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.28, 'rgba(220,238,255,0.88)');
  gradient.addColorStop(0.65, 'rgba(160,205,245,0.22)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createSatPointTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  // Crisp scientific circular marker with subtle anti-aliased falloff (prevents muddy white haze)
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  gradient.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  gradient.addColorStop(0.45, 'rgba(255,255,255,0.96)');
  gradient.addColorStop(0.70, 'rgba(235,248,255,0.48)');
  gradient.addColorStop(0.92, 'rgba(200,235,255,0.08)');
  gradient.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function createOrbitalEnvironmentMap(renderer) {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader?.();
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x06101f);

    // Subtle deep-space dome gradient
    const skyGeom = new THREE.SphereGeometry(20, 16, 12);
    const skyMat = new THREE.MeshBasicMaterial({ color: 0x0a1a30, side: THREE.BackSide });
    envScene.add(new THREE.Mesh(skyGeom, skyMat));

    // Warm solar studio key disc
    const sunDiscGeom = new THREE.CircleGeometry(3.2, 20);
    const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfff5e4, side: THREE.DoubleSide });
    const sunDisc = new THREE.Mesh(sunDiscGeom, sunDiscMat);
    sunDisc.position.set(-10, 7, 10);
    sunDisc.lookAt(0, 0, 0);
    envScene.add(sunDisc);

    // Secondary crisp rim panel for specular edge definition on metals & Kapton foil
    const rimGeom = new THREE.PlaneGeometry(12, 6);
    const rimMat = new THREE.MeshBasicMaterial({ color: 0x5ca4e8, side: THREE.DoubleSide });
    const rimPanel = new THREE.Mesh(rimGeom, rimMat);
    rimPanel.position.set(11, 4, -8);
    rimPanel.lookAt(0, 0, 0);
    envScene.add(rimPanel);

    // Cool Earth-albedo bounce card below
    const earthBounceGeom = new THREE.CircleGeometry(11, 20);
    const earthBounceMat = new THREE.MeshBasicMaterial({ color: 0x2f7ec4, side: THREE.DoubleSide });
    const earthBounce = new THREE.Mesh(earthBounceGeom, earthBounceMat);
    earthBounce.position.set(0, -10, 0);
    earthBounce.rotation.x = -Math.PI / 2;
    envScene.add(earthBounce);

    const envRT = pmrem.fromScene(envScene, 0.04);
    skyGeom.dispose(); skyMat.dispose();
    sunDiscGeom.dispose(); sunDiscMat.dispose();
    rimGeom.dispose(); rimMat.dispose();
    earthBounceGeom.dispose(); earthBounceMat.dispose();
    pmrem.dispose();
    return envRT;
  } catch (err) {
    console.warn('Unable to generate procedural PMREM environment:', err);
    return null;
  }
}

function buildReticleRing(colorHex = 0x70d9eb, innerR = 0.11, outerR = 0.125) {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 36), mat);
  mesh.name = 'reticle';
  return mesh;
}

export function getObjectColorHex(object) {
  if (!object) return 0x38d9f5;
  if (object.objectType === 'ROCKET BODY') return 0xf59e0b;
  if (object.objectType === 'DEBRIS') return 0xfb7185;
  if (object.objectType === 'UNCLASSIFIED') return 0x94a3b8;
  switch (object.constellation) {
    case 'Space Stations': return 0xfde68a;
    case 'Starlink': return 0x38d9f5;
    case 'OneWeb': return 0x60a5fa;
    case 'GPS':
    case 'Galileo':
    case 'GLONASS':
    case 'BeiDou': return 0x34d399;
    case 'Iridium': return 0x7dd3fc;
    default:
      if (object.status === 'Defunct') return 0xc084fc;
      if (object.category === 'Weather') return 0x67e8f9;
      if (object.category === 'Science / Earth Obs') return 0x6ee7b7;
      return 0x93c5fd;
  }
}

export function createOrbitalScene(canvas) {
  const parentElement = canvas.parentElement || document.body;
  const width = Math.max(parentElement.clientWidth, 1);
  const height = Math.max(parentElement.clientHeight, 1);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  });

  const gl = renderer.getContext();
  const debugInfo = gl?.getExtension?.('WEBGL_debug_renderer_info');
  const gpuName = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
  const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(gpuName);
  const maxTextureSize = Math.min(renderer.capabilities.maxTextureSize || 4096, isSoftwareRenderer ? 2048 : 4096);
  const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy?.() || 1, 8);
  const pixelRatio = isSoftwareRenderer ? 1 : Math.min(window.devicePixelRatio || 1, 2);

  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const envRenderTarget = createOrbitalEnvironmentMap(renderer);
  if (envRenderTarget) {
    scene.environment = envRenderTarget.texture;
  }
  const spacecraftLib = createSpacecraftLibrary(maxAnisotropy);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.015, 260);
  camera.position.set(0, 2.1, 8.2);
  camera.lookAt(0, 0, 0);
  const initialCameraPosition = camera.position.clone();

  const root = new THREE.Group();
  scene.add(root);

  scene.add(new THREE.AmbientLight(0x6b8aa8, 0.58));
  const sunLight = new THREE.DirectionalLight(0xfff6e8, 2.65);
  sunLight.position.set(-4, 3, 5);
  root.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.62);
  rimLight.position.set(5, 2, -6);
  root.add(rimLight);

  // Subtle local Earth-albedo bounce light illuminating nadir sides of focused spacecraft in close-up mode
  const earthBounceLight = new THREE.PointLight(0x4aa8ff, 0, 2.0, 1.4);
  root.add(earthBounceLight);

  const earthRadius = EARTH_RADIUS_KM * WORLD_SCALE;
  const earthFrame = new THREE.Group();
  root.add(earthFrame);

  const fallbackDayTexture = createFallbackEarthTexture();
  const fallbackNightTexture = createSolidTexture(0, 0, 0, 255);
  const fallbackSpecularTexture = createSolidTexture(40, 40, 40, 255);
  const fallbackCloudTexture = createSolidTexture(0, 0, 0, 255);
  const fallbackNormalTexture = createSolidTexture(128, 128, 255, 255);
  const starSpriteTexture = createStarSpriteTexture();
  const satPointTexture = createSatPointTexture();

  const earthUniforms = {
    uDayMap: { value: fallbackDayTexture },
    uNightMap: { value: fallbackNightTexture },
    uSpecularMap: { value: fallbackSpecularTexture },
    uNormalMap: { value: fallbackNormalTexture },
    uSunDirection: { value: new THREE.Vector3(-0.6, 0.35, 0.72).normalize() },
    uCameraPosition: { value: camera.position.clone() },
    uHasNightMap: { value: 0.0 },
    uHasNormalMap: { value: 0.0 }
  };

  const cloudUniforms = {
    uCloudMap: { value: fallbackCloudTexture },
    uSunDirection: { value: new THREE.Vector3(-0.6, 0.35, 0.72).normalize() }
  };

  const loadedTextures = [];
  const textureLoader = new THREE.TextureLoader();

  function loadTexture(url, options, onLoad) {
    textureLoader.load(
      url,
      (texture) => {
        fitTextureToLimit(texture, maxTextureSize);
        if (options.colorSpace) texture.colorSpace = options.colorSpace;
        if (options.wrap) {
          texture.wrapS = THREE.RepeatWrapping;
          texture.wrapT = THREE.ClampToEdgeWrapping;
        }
        texture.anisotropy = maxAnisotropy;
        texture.needsUpdate = true;
        loadedTextures.push(texture);
        onLoad(texture);
      },
      undefined,
      (error) => {
        console.warn(`Unable to load orbital texture ${url}; continuing with fallback surface.`, error);
      }
    );
  }

  const earthMaterial = new THREE.ShaderMaterial({
    uniforms: earthUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uSpecularMap;
      uniform sampler2D uNormalMap;
      uniform vec3 uSunDirection;
      uniform vec3 uCameraPosition;
      uniform float uHasNightMap;
      uniform float uHasNormalMap;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(length(uSunDirection) > 0.0001 ? uSunDirection : vec3(-0.6, 0.35, 0.72));
        vec3 V = normalize(uCameraPosition - vWorldPosition);
        vec3 H = normalize(L + V);

        float ndl = dot(N, L);
        float dayFactor = smoothstep(-0.14, 0.24, ndl);
        float diffuse = max(ndl, 0.0);

        // Decode sRGB albedo/night maps into linear space for accurate contrast & lighting
        vec3 dayColor = pow(max(texture2D(uDayMap, vUv).rgb, vec3(0.0)), vec3(2.15));
        vec3 nightLights = pow(max(texture2D(uNightMap, vUv).rgb, vec3(0.0)), vec3(2.0)) * uHasNightMap;
        float specMask = texture2D(uSpecularMap, vUv).r;

        // Subtle topographic micro-relief modulation on continents
        vec3 nSample = texture2D(uNormalMap, vUv).rgb * 2.0 - 1.0;
        float relief = mix(1.0, clamp(1.0 + nSample.r * 0.20 + nSample.g * 0.14, 0.78, 1.24), uHasNormalMap * (1.0 - specMask));

        // Lift oceans slightly so continents and water stay cleanly readable behind LEO markers
        vec3 balancedDay = mix(dayColor * 1.18, dayColor * 1.32 + vec3(0.015, 0.055, 0.105), specMask * 0.55);
        vec3 litDay = balancedDay * relief * (0.28 + 1.05 * diffuse);

        // Crisp solar specular ocean glint
        float spec = pow(max(dot(N, H), 0.0), 48.0) * specMask * dayFactor * 0.52;
        litDay += vec3(0.72, 0.88, 1.0) * spec;

        // Night hemisphere: readable earthshine silhouette + warm city lights
        vec3 nightSide = balancedDay * 0.19 + vec3(0.012, 0.028, 0.052) + nightLights * vec3(1.25, 0.86, 0.44) * 1.75;

        // Subtle Rayleigh twilight terminator band
        float twilight = exp(-pow(ndl * 6.8, 2.0));
        vec3 twilightTint = vec3(0.32, 0.14, 0.07) * twilight * 0.22;

        // Atmospheric limb Fresnel scattering (kept crisp so Earth border reads clearly)
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        vec3 limbColor = mix(vec3(0.07, 0.24, 0.48), vec3(0.24, 0.68, 1.0), dayFactor);
        vec3 colorLinear = mix(nightSide, litDay, dayFactor) + twilightTint + limbColor * fresnel * (0.24 + 0.46 * dayFactor);

        // Gentle filmic shoulder + encode back to sRGB
        colorLinear = colorLinear / (1.0 + colorLinear * 0.28);
        vec3 color = pow(max(colorLinear, vec3(0.0)), vec3(1.0 / 2.2));
        gl_FragColor = vec4(color, 1.0);
      }
    `
  });

  const earth = new THREE.Mesh(new THREE.SphereGeometry(earthRadius, 96, 72), earthMaterial);
  earth.renderOrder = 0;
  earthFrame.add(earth);

  const cloudDriftGroup = new THREE.Group();
  earthFrame.add(cloudDriftGroup);
  const cloudMaterial = new THREE.ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uCloudMap;
      uniform vec3 uSunDirection;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(length(uSunDirection) > 0.0001 ? uSunDirection : vec3(-0.6, 0.35, 0.72));
        float sun = smoothstep(-0.18, 0.30, dot(N, L));
        float cover = texture2D(uCloudMap, vUv).r;
        float alpha = cover * mix(0.05, 0.34, sun);
        vec3 color = mix(vec3(0.18, 0.26, 0.38), vec3(0.92, 0.96, 1.0), sun);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.007, 72, 54), cloudMaterial);
  clouds.renderOrder = 0;
  cloudDriftGroup.add(clouds);

  const atmosphereMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uCameraPosition: { value: camera.position.clone() },
      uSunDirection: { value: new THREE.Vector3(-0.6, 0.35, 0.72).normalize() }
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      varying vec3 vWorldNormal;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uCameraPosition;
      uniform vec3 uSunDirection;
      varying vec3 vWorldPosition;
      varying vec3 vWorldNormal;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(uCameraPosition - vWorldPosition);
        vec3 L = normalize(length(uSunDirection) > 0.0001 ? uSunDirection : vec3(-0.6, 0.35, 0.72));
        float glow = pow(clamp(dot(-N, V) * 1.32, 0.0, 1.0), 4.0);
        float sunlit = smoothstep(-0.22, 0.36, dot(N, L));
        vec3 dayAtmo = vec3(0.22, 0.62, 0.98);
        vec3 nightAtmo = vec3(0.08, 0.22, 0.42);
        vec3 color = mix(nightAtmo, dayAtmo, sunlit);
        gl_FragColor = vec4(color, glow * mix(0.20, 0.64, sunlit));
      }
    `,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.088, 72, 54), atmosphereMaterial);
  atmosphere.renderOrder = -0.5;
  earthFrame.add(atmosphere);

  loadTexture('/assets/textures/earth-blue-marble.jpg', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    earthUniforms.uDayMap.value = texture;
  });
  loadTexture('/assets/textures/earth-lights.png', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    earthUniforms.uNightMap.value = texture;
    earthUniforms.uHasNightMap.value = 1.0;
  });
  loadTexture('/assets/textures/earth-specular.jpg', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    earthUniforms.uSpecularMap.value = texture;
  });
  loadTexture('/assets/textures/earth-normal.jpg', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    earthUniforms.uNormalMap.value = texture;
    earthUniforms.uHasNormalMap.value = 1.0;
  });
  loadTexture('/assets/textures/earth-clouds.png', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    cloudUniforms.uCloudMap.value = texture;
  });

  // Deterministic starfield
  const random = (() => {
    let seed = 42017;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();

  const starCount = isSoftwareRenderer ? 1200 : 2200;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const radius = 38 + random() * 82;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    starPositions[i * 3 + 2] = radius * Math.cos(phi);

    const tint = random();
    const dim = 0.45 + random() * 0.45;
    if (tint < 0.25) {
      starColors[i * 3] = 0.72 * dim;
      starColors[i * 3 + 1] = 0.86 * dim;
      starColors[i * 3 + 2] = 1.0 * dim;
    } else if (tint < 0.4) {
      starColors[i * 3] = 1.0 * dim;
      starColors[i * 3 + 1] = 0.9 * dim;
      starColors[i * 3 + 2] = 0.76 * dim;
    } else {
      starColors[i * 3] = dim;
      starColors[i * 3 + 1] = dim;
      starColors[i * 3 + 2] = dim;
    }
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({
    size: 0.22,
    map: starSpriteTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    sizeAttenuation: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  stars.renderOrder = -1;
  root.add(stars);

  // Reusable math scratchpads (zero-GC inside render/propagation loops)
  const _color = new THREE.Color();
  const _eci = { x: 0, y: 0, z: 0 };
  const _localHitPoint = new THREE.Vector3();
  const _earthCenterWorld = new THREE.Vector3();
  const _earthSphere = new THREE.Sphere(_earthCenterWorld, earthRadius * 0.992);
  const _earthHitPoint = new THREE.Vector3();
  const _focusLocalPos = new THREE.Vector3();
  const _focusWorldPos = new THREE.Vector3();
  const _velLocal = new THREE.Vector3();
  const _nadirLocal = new THREE.Vector3();
  const _sideLocal = new THREE.Vector3();
  const _upLocal = new THREE.Vector3();
  const _rotMat = new THREE.Matrix4();
  const _orientQuat = new THREE.Quaternion();
  const _desiredCamWorld = new THREE.Vector3();
  const _desiredLookWorld = new THREE.Vector3();
  const _currentLookWorld = new THREE.Vector3(0, 0, 0);
  const _tmpVecA = new THREE.Vector3();
  const _tmpVecB = new THREE.Vector3();
  let popBuildToken = 0;

  // Scientific GPU point population manager (keeps ALL catalogue objects loaded on GPU;
  // toggles category visibility via aAlpha and density thinning via deterministic aDensityRank)
  const populationGroup = new THREE.Group();
  root.add(populationGroup);
  let popObjects = [];
  let popPoints = null;
  let popGeom = null;
  let popPositions = null;
  let popColors = null;
  let popSizes = null;
  let popAlphas = null;
  let popDensityRanks = null;
  let popValidFlags = null; // 1 = propagated, 0 = failed
  let popVisibleFn = () => true;
  let popCursor = 0;
  let popTotal = 0;
  let popPropagatedCount = 0;
  let popFailedCount = 0;
  let popFilterVisibleCount = 0;
  let popDisplayVisibleCount = 0;
  let popFailureReasons = {};
  let popInitialPropMs = 0;
  let popLastTickMs = 0;

  const markerOptions = {
    sizeScale: 0.85,
    opacityScale: 0.78,
    density: 1.0,
    enhancedVisibility: false,
    highlightSelected: false
  };

  const popMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uPointMap: { value: satPointTexture },
      uPixelRatio: { value: pixelRatio },
      uSizeScale: { value: markerOptions.sizeScale },
      uOpacityScale: { value: markerOptions.opacityScale },
      uDensity: { value: markerOptions.density },
      uEnhanced: { value: 0.0 },
      uDimFactor: { value: 1.0 },
      uMaxPointSize: { value: 9.5 }
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aDensityRank;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uPixelRatio;
      uniform float uSizeScale;
      uniform float uOpacityScale;
      uniform float uDensity;
      uniform float uEnhanced;
      uniform float uDimFactor;
      uniform float uMaxPointSize;
      void main() {
        vColor = color;
        if (aAlpha <= 0.01 || aDensityRank > uDensity) {
          vAlpha = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 0.0);
          gl_PointSize = 0.0;
          return;
        }
        vAlpha = clamp(aAlpha * uOpacityScale * uDimFactor * mix(1.0, 1.25, uEnhanced), 0.0, 1.0);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(-mvPosition.z, 1.5);
        float scaleFactor = uSizeScale * mix(1.0, 1.55, uEnhanced);
        float minPx = mix(1.25, 2.1, uEnhanced) * uPixelRatio;
        float maxPx = uMaxPointSize * uPixelRatio;
        gl_PointSize = clamp(aSize * scaleFactor * uPixelRatio * (7.2 / dist), minPx, maxPx);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uPointMap;
      uniform float uEnhanced;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.01) discard;
        vec4 tex = texture2D(uPointMap, gl_PointCoord);
        if (tex.a < 0.08) discard;
        // Subtle core boost without saturating overlapping LEO shells to pure white
        vec3 rgb = mix(vColor * 0.94, vColor * 1.18 + vec3(0.08), uEnhanced * tex.a);
        gl_FragColor = vec4(rgb, tex.a * vAlpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    vertexColors: true,
    blending: THREE.NormalBlending
  });

  function basePointSizeFor(obj) {
    if (obj.constellation === 'Space Stations') return 7.8;
    if (obj.objectType === 'ROCKET BODY') return 3.6;
    if (obj.objectType === 'DEBRIS') return 2.45;
    if (obj.constellation === 'Starlink') return 2.85;
    if (obj.constellation === 'GPS' || obj.constellation === 'Galileo' || obj.constellation === 'GLONASS' || obj.constellation === 'BeiDou') return 4.0;
    return 3.1;
  }

  function baseAlphaFor(obj) {
    if (obj.constellation === 'Space Stations') return 1.0;
    if (obj.objectType === 'DEBRIS') return 0.54;
    if (obj.objectType === 'ROCKET BODY') return 0.80;
    if (obj.constellation === 'Starlink') return 0.72;
    return 0.82;
  }

  function recountDisplayVisible() {
    if (!popAlphas || !popDensityRanks || !popTotal) {
      popDisplayVisibleCount = 0;
      return;
    }
    const d = markerOptions.density;
    let vis = 0;
    for (let i = 0; i < popTotal; i += 1) {
      if (popAlphas[i] > 0 && popDensityRanks[i] <= d) vis += 1;
    }
    popDisplayVisibleCount = vis;
  }

  function syncMarkerUniforms() {
    popMaterial.uniforms.uSizeScale.value = markerOptions.sizeScale;
    popMaterial.uniforms.uOpacityScale.value = markerOptions.opacityScale;
    popMaterial.uniforms.uDensity.value = markerOptions.density;
    popMaterial.uniforms.uEnhanced.value = markerOptions.enhancedVisibility ? 1.0 : 0.0;
    popMaterial.uniforms.uMaxPointSize.value = markerOptions.enhancedVisibility ? 15.5 : 9.5;
    popMaterial.uniforms.uDimFactor.value = (markerOptions.highlightSelected && focusedObject) ? 0.34 : 1.0;
    const nextBlending = markerOptions.enhancedVisibility ? THREE.AdditiveBlending : THREE.NormalBlending;
    if (popMaterial.blending !== nextBlending) {
      popMaterial.blending = nextBlending;
      popMaterial.needsUpdate = true;
    }
    recountDisplayVisible();
  }

  function setMarkerOptions(partial = {}) {
    if (Number.isFinite(partial.sizeScale)) {
      markerOptions.sizeScale = THREE.MathUtils.clamp(Number(partial.sizeScale), 0.35, 2.5);
    }
    if (Number.isFinite(partial.opacityScale)) {
      markerOptions.opacityScale = THREE.MathUtils.clamp(Number(partial.opacityScale), 0.1, 1.0);
    }
    if (Number.isFinite(partial.density)) {
      markerOptions.density = THREE.MathUtils.clamp(Number(partial.density), 0.05, 1.0);
    }
    if (typeof partial.enhancedVisibility === 'boolean') {
      markerOptions.enhancedVisibility = partial.enhancedVisibility;
    }
    if (typeof partial.highlightSelected === 'boolean') {
      markerOptions.highlightSelected = partial.highlightSelected;
    }
    syncMarkerUniforms();
    return getMarkerOptions();
  }

  function getMarkerOptions() {
    return { ...markerOptions };
  }

  function clearPopulation() {
    popBuildToken += 1;
    if (popPoints) {
      populationGroup.remove(popPoints);
      popPoints = null;
    }
    if (popGeom) {
      popGeom.dispose();
      popGeom = null;
    }
    popObjects = [];
    popPositions = null;
    popColors = null;
    popSizes = null;
    popAlphas = null;
    popDensityRanks = null;
    popValidFlags = null;
    popCursor = 0;
    popTotal = 0;
    popPropagatedCount = 0;
    popFailedCount = 0;
    popFilterVisibleCount = 0;
    popDisplayVisibleCount = 0;
    popFailureReasons = {};
  }

  function setPopulation(objects, date = new Date(), { colorFn = getObjectColorHex, visibilityFn = null } = {}) {
    clearPopulation();
    if (!Array.isArray(objects) || !objects.length) return;
    if (typeof visibilityFn === 'function') popVisibleFn = visibilityFn;

    popObjects = objects;
    popTotal = objects.length;
    popPositions = new Float32Array(popTotal * 3);
    popColors = new Float32Array(popTotal * 3);
    popSizes = new Float32Array(popTotal);
    popAlphas = new Float32Array(popTotal);
    popDensityRanks = new Float32Array(popTotal);
    popValidFlags = new Uint8Array(popTotal);
    popFailureReasons = {};

    const tPropStart = performance.now();
    const targetSec = date.getTime() / 1000;
    let okCount = 0;
    let failCount = 0;
    let filterVisCount = 0;
    let displayVisCount = 0;
    const dLimit = markerOptions.density;

    for (let i = 0; i < popTotal; i += 1) {
      const obj = popObjects[i];
      _color.setHex(colorFn(obj));
      popColors[i * 3] = _color.r;
      popColors[i * 3 + 1] = _color.g;
      popColors[i * 3 + 2] = _color.b;
      popSizes[i] = basePointSizeFor(obj);
      // Golden-ratio quasi-random rank gives uniform shell thinning at any density slider setting
      const rank = obj.constellation === 'Space Stations' ? 0.0 : ((i * 0.6180339887498949) % 1);
      popDensityRanks[i] = rank;

      if (propagatePositionAtSec(obj, targetSec, _eci)) {
        popPositions[i * 3] = _eci.x * WORLD_SCALE;
        popPositions[i * 3 + 1] = _eci.z * WORLD_SCALE;
        popPositions[i * 3 + 2] = -_eci.y * WORLD_SCALE;
        popValidFlags[i] = 1;
        okCount += 1;
        const vis = popVisibleFn(obj) ? baseAlphaFor(obj) : 0;
        popAlphas[i] = vis;
        if (vis > 0) {
          filterVisCount += 1;
          if (rank <= dLimit) displayVisCount += 1;
        }
      } else {
        popPositions[i * 3] = 99999;
        popPositions[i * 3 + 1] = 99999;
        popPositions[i * 3 + 2] = 99999;
        popValidFlags[i] = 0;
        popAlphas[i] = 0;
        failCount += 1;
        const reason = obj._sgp4Reason || 'Unknown propagation failure';
        popFailureReasons[reason] = (popFailureReasons[reason] || 0) + 1;
      }
    }
    popPropagatedCount = okCount;
    popFailedCount = failCount;
    popFilterVisibleCount = filterVisCount;
    popDisplayVisibleCount = displayVisCount;
    popInitialPropMs = performance.now() - tPropStart;

    popGeom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(popPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    popGeom.setAttribute('position', posAttr);
    popGeom.setAttribute('color', new THREE.BufferAttribute(popColors, 3));
    popGeom.setAttribute('aSize', new THREE.BufferAttribute(popSizes, 1));
    const alphaAttr = new THREE.BufferAttribute(popAlphas, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    popGeom.setAttribute('aAlpha', alphaAttr);
    popGeom.setAttribute('aDensityRank', new THREE.BufferAttribute(popDensityRanks, 1));

    popPoints = new THREE.Points(popGeom, popMaterial);
    popPoints.frustumCulled = false;
    popPoints.renderOrder = 3;
    populationGroup.add(popPoints);
    popCursor = 0;
  }

  /**
   * Time-sliced progressive population loader. Propagates objects in ~13 ms
   * requestAnimationFrame chunks so the browser UI remains responsive while
   * mounting 35k+ orbital records.
   */
  function setPopulationProgressive(
    objects,
    date = new Date(),
    {
      colorFn = getObjectColorHex,
      visibilityFn = null,
      chunkSize = 2600,
      frameBudgetMs = 13,
      onProgress = null,
      isCancelled = null
    } = {}
  ) {
    clearPopulation();
    if (!Array.isArray(objects) || !objects.length) {
      return Promise.resolve({ cancelled: false, stats: getPopulationStats() });
    }
    const myToken = popBuildToken;
    if (typeof visibilityFn === 'function') popVisibleFn = visibilityFn;

    popObjects = objects;
    popTotal = objects.length;
    popPositions = new Float32Array(popTotal * 3);
    popColors = new Float32Array(popTotal * 3);
    popSizes = new Float32Array(popTotal);
    popAlphas = new Float32Array(popTotal);
    popDensityRanks = new Float32Array(popTotal);
    popValidFlags = new Uint8Array(popTotal);
    popFailureReasons = {};

    popGeom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(popPositions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(popColors, 3);
    const sizeAttr = new THREE.BufferAttribute(popSizes, 1);
    const alphaAttr = new THREE.BufferAttribute(popAlphas, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    const rankAttr = new THREE.BufferAttribute(popDensityRanks, 1);

    popGeom.setAttribute('position', posAttr);
    popGeom.setAttribute('color', colAttr);
    popGeom.setAttribute('aSize', sizeAttr);
    popGeom.setAttribute('aAlpha', alphaAttr);
    popGeom.setAttribute('aDensityRank', rankAttr);
    popGeom.setDrawRange(0, 0);

    popPoints = new THREE.Points(popGeom, popMaterial);
    popPoints.frustumCulled = false;
    popPoints.renderOrder = 3;
    populationGroup.add(popPoints);
    popCursor = 0;

    const targetSec = date.getTime() / 1000;
    const tStart = performance.now();
    let idx = 0;
    let okCount = 0;
    let failCount = 0;
    let filterVisCount = 0;
    let displayVisCount = 0;
    const dLimit = markerOptions.density;

    return new Promise((resolve) => {
      function step() {
        if (myToken !== popBuildToken || (typeof isCancelled === 'function' && isCancelled())) {
          resolve({ cancelled: true, stats: getPopulationStats() });
          return;
        }
        const sliceStart = performance.now();
        let inChunk = 0;
        while (idx < popTotal && (inChunk < 350 || (inChunk < chunkSize && performance.now() - sliceStart < frameBudgetMs))) {
          const obj = popObjects[idx];
          _color.setHex(colorFn(obj));
          popColors[idx * 3] = _color.r;
          popColors[idx * 3 + 1] = _color.g;
          popColors[idx * 3 + 2] = _color.b;
          popSizes[idx] = basePointSizeFor(obj);
          const rank = obj.constellation === 'Space Stations' ? 0.0 : ((idx * 0.6180339887498949) % 1);
          popDensityRanks[idx] = rank;

          if (propagatePositionAtSec(obj, targetSec, _eci)) {
            popPositions[idx * 3] = _eci.x * WORLD_SCALE;
            popPositions[idx * 3 + 1] = _eci.z * WORLD_SCALE;
            popPositions[idx * 3 + 2] = -_eci.y * WORLD_SCALE;
            popValidFlags[idx] = 1;
            okCount += 1;
            const vis = popVisibleFn(obj) ? baseAlphaFor(obj) : 0;
            popAlphas[idx] = vis;
            if (vis > 0) {
              filterVisCount += 1;
              if (rank <= dLimit) displayVisCount += 1;
            }
          } else {
            popPositions[idx * 3] = 99999;
            popPositions[idx * 3 + 1] = 99999;
            popPositions[idx * 3 + 2] = 99999;
            popValidFlags[idx] = 0;
            popAlphas[idx] = 0;
            failCount += 1;
            const reason = obj._sgp4Reason || 'Unknown propagation failure';
            popFailureReasons[reason] = (popFailureReasons[reason] || 0) + 1;
          }
          idx += 1;
          inChunk += 1;
        }

        popPropagatedCount = okCount;
        popFailedCount = failCount;
        popFilterVisibleCount = filterVisCount;
        popDisplayVisibleCount = displayVisCount;
        popInitialPropMs = performance.now() - tStart;

        popGeom.setDrawRange(0, idx);
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        alphaAttr.needsUpdate = true;
        rankAttr.needsUpdate = true;

        if (typeof onProgress === 'function') {
          onProgress({
            processed: idx,
            total: popTotal,
            propagated: okCount,
            failed: failCount,
            visible: filterVisCount,
            displayVisible: displayVisCount
          });
        }

        if (idx < popTotal) {
          requestAnimationFrame(step);
        } else {
          resolve({ cancelled: false, stats: getPopulationStats() });
        }
      }
      requestAnimationFrame(step);
    });
  }

  function applyVisibilityFilter(visibilityFn) {
    popVisibleFn = typeof visibilityFn === 'function' ? visibilityFn : () => true;
    if (!popGeom || !popAlphas || !popTotal) {
      return { visible: 0, displayVisible: 0, hidden: 0, thinnedOut: 0 };
    }
    let filterVis = 0;
    let displayVis = 0;
    const dLimit = markerOptions.density;
    for (let i = 0; i < popTotal; i += 1) {
      if (!popValidFlags[i]) {
        popAlphas[i] = 0;
        continue;
      }
      const obj = popObjects[i];
      const show = popVisibleFn(obj);
      const a = show ? baseAlphaFor(obj) : 0;
      popAlphas[i] = a;
      if (a > 0) {
        filterVis += 1;
        if (popDensityRanks[i] <= dLimit) displayVis += 1;
      }
    }
    popFilterVisibleCount = filterVis;
    popDisplayVisibleCount = displayVis;
    popGeom.attributes.aAlpha.needsUpdate = true;
    return {
      visible: filterVis,
      displayVisible: displayVis,
      hidden: Math.max(0, popPropagatedCount - filterVis),
      thinnedOut: Math.max(0, filterVis - displayVis)
    };
  }

  function getFailureReasons() {
    return { ...popFailureReasons };
  }

  function getPopulationStats() {
    return {
      totalLoaded: popTotal,
      propagated: popPropagatedCount,
      failed: popFailedCount,
      visible: popFilterVisibleCount,
      displayVisible: popDisplayVisibleCount,
      thinnedByDensity: Math.max(0, popFilterVisibleCount - popDisplayVisibleCount),
      hiddenByFilter: Math.max(0, popPropagatedCount - popFilterVisibleCount),
      initialPropagationMs: Number(popInitialPropMs.toFixed(1)),
      lastTickMs: Number(popLastTickMs.toFixed(1)),
      isSoftwareRenderer
    };
  }

  function updatePopulation(date = new Date(), maxPerTick = 6000) {
    if (!popTotal || !popGeom) return false;
    const tTickStart = performance.now();
    const targetSec = date.getTime() / 1000;
    const budget = popTotal <= maxPerTick ? popTotal : (isSoftwareRenderer ? Math.min(2000, maxPerTick) : maxPerTick);

    let processed = 0;
    let idx = popCursor;
    let validityChanged = false;
    while (processed < budget) {
      const obj = popObjects[idx];
      const wasValid = popValidFlags[idx] === 1;
      const wasVisible = popAlphas[idx] > 0;
      if (propagatePositionAtSec(obj, targetSec, _eci)) {
        popPositions[idx * 3] = _eci.x * WORLD_SCALE;
        popPositions[idx * 3 + 1] = _eci.z * WORLD_SCALE;
        popPositions[idx * 3 + 2] = -_eci.y * WORLD_SCALE;
        if (!wasValid) {
          popValidFlags[idx] = 1;
          popPropagatedCount += 1;
          popFailedCount = Math.max(0, popFailedCount - 1);
          const nextAlpha = popVisibleFn(obj) ? baseAlphaFor(obj) : 0;
          popAlphas[idx] = nextAlpha;
          if (nextAlpha > 0) {
            popFilterVisibleCount += 1;
            if (popDensityRanks[idx] <= markerOptions.density) popDisplayVisibleCount += 1;
          }
          validityChanged = true;
        }
      } else {
        popPositions[idx * 3] = 99999;
        popPositions[idx * 3 + 1] = 99999;
        popPositions[idx * 3 + 2] = 99999;
        if (wasValid) {
          popValidFlags[idx] = 0;
          popPropagatedCount = Math.max(0, popPropagatedCount - 1);
          popFailedCount += 1;
          if (wasVisible) {
            popFilterVisibleCount = Math.max(0, popFilterVisibleCount - 1);
            if (popDensityRanks[idx] <= markerOptions.density) {
              popDisplayVisibleCount = Math.max(0, popDisplayVisibleCount - 1);
            }
          }
          popAlphas[idx] = 0;
          const reason = obj._sgp4Reason || 'Unknown propagation failure';
          popFailureReasons[reason] = (popFailureReasons[reason] || 0) + 1;
          validityChanged = true;
        }
      }
      processed += 1;
      idx = (idx + 1) % popTotal;
    }
    popCursor = idx;
    popGeom.attributes.position.needsUpdate = true;
    if (validityChanged) popGeom.attributes.aAlpha.needsUpdate = true;
    popLastTickMs = performance.now() - tTickStart;
    return validityChanged;
  }

  // Population orbital paths group (used for Category Orbits & Full Overview modes)
  const sampleOrbitsGroup = new THREE.Group();
  root.add(sampleOrbitsGroup);
  let lastSampleOrbitCount = 0;

  function clearSampleOrbits() {
    while (sampleOrbitsGroup.children.length) {
      const child = sampleOrbitsGroup.children[0];
      sampleOrbitsGroup.remove(child);
      child.geometry?.dispose();
      child.material?.dispose();
    }
    lastSampleOrbitCount = 0;
  }

  function setSampleOrbits(objects, date = new Date(), { maxPaths = 60, opacity = 0.24, visible = true } = {}) {
    clearSampleOrbits();
    sampleOrbitsGroup.visible = Boolean(visible);
    if (!Array.isArray(objects) || !objects.length || !visible || maxPaths <= 0) return 0;
    const stride = Math.max(1, Math.floor(objects.length / maxPaths));
    let built = 0;
    for (let i = 0; i < objects.length && built < maxPaths; i += stride) {
      const obj = objects[i];
      if (obj._sgp4Invalid) continue;
      const steps = obj.regime === 'GEO' || obj.regime === 'MEO' ? 68 : 48;
      const pts = propagateOrbitSamples(obj, date, null, steps);
      if (pts.length >= 6) {
        addOrbitLine(pts, getObjectColorHex(obj), opacity, sampleOrbitsGroup, true);
        built += 1;
      }
    }
    lastSampleOrbitCount = built;
    return built;
  }

  function setSampleOrbitsVisible(visible) {
    sampleOrbitsGroup.visible = Boolean(visible);
  }

  // Hover highlight reticle
  const hoverRing = new THREE.Mesh(
    new THREE.RingGeometry(0.065, 0.082, 28),
    new THREE.MeshBasicMaterial({
      color: 0x38d9f5,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  hoverRing.visible = false;
  hoverRing.renderOrder = 6;
  root.add(hoverRing);
  let hoveredObject = null;
  let lastHoverCheckMs = 0;

  // Focused selected-object overlay (realistic procedural PBR spacecraft + orbit path + plane + nadir line)
  const focusGroup = new THREE.Group();
  root.add(focusGroup);
  let focusedObject = null;
  let focusedMarker = null;
  let focusedModelBody = null;
  let focusedReticle = null;
  let focusedModelInfo = null;
  let focusedOrbitLine = null;
  let focusedPlaneMesh = null;
  let focusedNadirLine = null;
  let focusedSubSatDot = null;
  const _nadirPos = new Float32Array(6);

  // Camera tracking mode state ('earth' overview vs 'track' target-locked spacecraft inspection)
  let cameraMode = 'earth';
  let onCameraModeChange = null;
  let trackYaw = 0.72;
  let trackPitch = 0.34;
  let trackDist = 0.42;
  let cameraTarget = null;
  let returningToEarth = false;

  function setCameraMode(nextMode) {
    if (cameraMode === nextMode) return;
    cameraMode = nextMode;
    if (typeof onCameraModeChange === 'function') {
      onCameraModeChange({ mode: cameraMode, modelInfo: focusedModelInfo });
    }
  }

  function clearFocusVisuals() {
    while (focusGroup.children.length) {
      const child = focusGroup.children[0];
      focusGroup.remove(child);
      child.traverse?.((node) => {
        if (node.geometry) node.geometry.dispose();
        if (!node.userData?.sharedMaterial && node.material) {
          if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose());
          else node.material.dispose();
        }
      });
    }
    focusedObject = null;
    focusedMarker = null;
    focusedModelBody = null;
    focusedReticle = null;
    focusedModelInfo = null;
    focusedOrbitLine = null;
    focusedPlaneMesh = null;
    focusedNadirLine = null;
    focusedSubSatDot = null;
    earthBounceLight.intensity = 0;
    if (cameraMode === 'track') {
      exitTrackMode();
    }
    syncMarkerUniforms();
  }

  function addOrbitalPlane(points, color = 0x61d5e8, opacity = 0.09, parent = root) {
    if (!Array.isArray(points) || points.length < 4) return null;
    const vectors = points.map(toSceneVector).filter((p) => p.toArray().every(Number.isFinite));
    if (vectors.length < 4) return null;
    const vertices = [];
    for (let i = 0; i < vectors.length - 1; i += 1) {
      vertices.push(0, 0, 0, vectors[i].x, vectors[i].y, vectors[i].z, vectors[i + 1].x, vectors[i + 1].y, vectors[i + 1].z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  function updateNadirLine(satPosVec) {
    if (!focusedNadirLine || !focusedSubSatDot) return;
    const len = satPosVec.length();
    if (!Number.isFinite(len) || len <= earthRadius * 0.5) {
      focusedNadirLine.visible = false;
      focusedSubSatDot.visible = false;
      return;
    }
    const ratio = (earthRadius * 1.003) / len;
    const sx = satPosVec.x * ratio;
    const sy = satPosVec.y * ratio;
    const sz = satPosVec.z * ratio;
    _nadirPos[0] = sx; _nadirPos[1] = sy; _nadirPos[2] = sz;
    _nadirPos[3] = satPosVec.x; _nadirPos[4] = satPosVec.y; _nadirPos[5] = satPosVec.z;
    focusedNadirLine.geometry.attributes.position.needsUpdate = true;
    focusedNadirLine.computeLineDistances();
    focusedNadirLine.visible = true;
    focusedSubSatDot.position.set(sx, sy, sz);
    focusedSubSatDot.visible = true;
  }

  // Orient spacecraft body along real velocity vector (+Z forward) and local nadir (-Y Earth-facing)
  function orientSpacecraftBody(state, posVec) {
    if (!focusedModelBody || !state?.velocity) return;
    _velLocal.set(state.velocity.x, state.velocity.z, -state.velocity.y);
    if (_velLocal.lengthSq() < 1e-8) return;
    _velLocal.normalize();
    _nadirLocal.copy(posVec).negate();
    if (_nadirLocal.lengthSq() < 1e-8) return;
    _nadirLocal.normalize();

    // Right-hand basis: X = up × forward, Y = forward × X, Z = forward
    _upLocal.copy(_nadirLocal).negate();
    _sideLocal.crossVectors(_upLocal, _velLocal);
    if (_sideLocal.lengthSq() < 1e-6) return;
    _sideLocal.normalize();
    _upLocal.crossVectors(_velLocal, _sideLocal).normalize();
    _rotMat.makeBasis(_sideLocal, _upLocal, _velLocal);
    _orientQuat.setFromRotationMatrix(_rotMat);
    focusedModelBody.quaternion.copy(_orientQuat);
  }

  function setFocusedObject(object, date = new Date(), { showPlane = true, showOrbit = true, color = null } = {}) {
    // Preserve camera mode if swapping object directly inside clearFocusVisuals
    const wasTracking = cameraMode === 'track';
    while (focusGroup.children.length) {
      const child = focusGroup.children[0];
      focusGroup.remove(child);
      child.traverse?.((node) => {
        if (node.geometry) node.geometry.dispose();
        if (!node.userData?.sharedMaterial && node.material) {
          if (Array.isArray(node.material)) node.material.forEach((m) => m.dispose());
          else node.material.dispose();
        }
      });
    }
    focusedObject = null;
    focusedMarker = null;
    focusedModelBody = null;
    focusedReticle = null;
    focusedModelInfo = null;
    focusedOrbitLine = null;
    focusedPlaneMesh = null;
    focusedNadirLine = null;
    focusedSubSatDot = null;

    if (!object) {
      earthBounceLight.intensity = 0;
      if (wasTracking) exitTrackMode();
      syncMarkerUniforms();
      return null;
    }

    focusedObject = object;
    const accent = color ?? getObjectColorHex(object);

    const state = propagateObject(object, date);
    if (!state) {
      earthBounceLight.intensity = 0;
      if (wasTracking) exitTrackMode();
      syncMarkerUniforms();
      return null;
    }
    const osc = stateToElements(state);
    const period = orbitalPeriodSeconds(osc.a);
    const points = propagateOrbitSamples(object, date, Number.isFinite(period) ? period : null, 128);

    if (points.length >= 2) {
      focusedOrbitLine = addOrbitLine(points, accent, 0.88, focusGroup, true);
      if (focusedOrbitLine) {
        focusedOrbitLine.visible = Boolean(showOrbit);
        focusedOrbitLine.renderOrder = 4;
      }
      focusedPlaneMesh = addOrbitalPlane(points, accent, 0.085, focusGroup);
      if (focusedPlaneMesh) {
        focusedPlaneMesh.visible = Boolean(showOrbit && showPlane);
      }
    }

    const posVec = toSceneVector(state.position);
    focusedMarker = new THREE.Group();
    focusedMarker.position.copy(posVec);
    focusedMarker.renderOrder = 5;

    const { group: modelGroup, info } = spacecraftLib.buildModel(object);
    modelGroup.traverse((n) => { n.userData.sharedMaterial = true; });
    focusedModelBody = modelGroup;
    focusedModelInfo = info;
    orientSpacecraftBody(state, posVec);
    focusedMarker.add(modelGroup);

    focusedReticle = buildReticleRing(accent, 0.115, 0.13);
    focusedReticle.renderOrder = 6;
    focusedMarker.add(focusedReticle);

    focusGroup.add(focusedMarker);

    // Subtle nadir altitude drop line from current propagated position down to Earth surface
    const nadirGeom = new THREE.BufferGeometry();
    nadirGeom.setAttribute('position', new THREE.BufferAttribute(_nadirPos, 3));
    const nadirMat = new THREE.LineDashedMaterial({
      color: accent,
      transparent: true,
      opacity: 0.48,
      dashSize: 0.08,
      gapSize: 0.06,
      depthWrite: false
    });
    focusedNadirLine = new THREE.Line(nadirGeom, nadirMat);
    focusedNadirLine.renderOrder = 4;
    focusGroup.add(focusedNadirLine);

    focusedSubSatDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 12, 10),
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.85, depthWrite: false })
    );
    focusedSubSatDot.renderOrder = 5;
    focusGroup.add(focusedSubSatDot);
    updateNadirLine(posVec);

    if (wasTracking) {
      trackDist = THREE.MathUtils.clamp(info.inspectDistance || 0.40, 0.24, 0.85);
      if (typeof onCameraModeChange === 'function') {
        onCameraModeChange({ mode: cameraMode, modelInfo: focusedModelInfo });
      }
    }

    syncMarkerUniforms();
    return state;
  }

  function getFocusedModelInfo() {
    return focusedModelInfo || (focusedObject ? classifySpacecraftModel(focusedObject) : null);
  }

  function setSelectedOrbitVisible(showOrbit, showPlane = null) {
    if (focusedOrbitLine) focusedOrbitLine.visible = Boolean(showOrbit);
    if (focusedPlaneMesh) {
      focusedPlaneMesh.visible = showPlane === null ? Boolean(showOrbit && focusedPlaneMesh.visible) : Boolean(showOrbit && showPlane);
    }
  }

  function setSelectedPlaneVisible(showPlane) {
    if (focusedPlaneMesh) {
      focusedPlaneMesh.visible = Boolean(showPlane && (!focusedOrbitLine || focusedOrbitLine.visible));
    }
  }

  function updateFocusedObject(date = new Date()) {
    if (!focusedObject || !focusedMarker) return null;
    const state = propagateObject(focusedObject, date);
    if (state?.position) {
      _focusLocalPos.set(
        state.position.x * WORLD_SCALE,
        state.position.z * WORLD_SCALE,
        -state.position.y * WORLD_SCALE
      );
      focusedMarker.position.copy(_focusLocalPos);
      orientSpacecraftBody(state, _focusLocalPos);
      updateNadirLine(_focusLocalPos);
    }
    return state;
  }

  function inspectObject(object, date = new Date()) {
    const targetObj = object || focusedObject;
    if (!targetObj) return;
    if (!focusedObject || String(focusedObject.id) !== String(targetObj.id)) {
      setFocusedObject(targetObj, date);
    }
    const state = updateFocusedObject(date);
    if (!state?.position || !focusedMarker) return;

    const info = getFocusedModelInfo();
    trackDist = THREE.MathUtils.clamp(info?.inspectDistance || 0.40, 0.24, 0.85);
    // Start from a crisp 3/4 lit aerospace viewing angle
    trackYaw = 0.78;
    trackPitch = 0.34;
    returningToEarth = false;
    cameraTarget = null;
    setCameraMode('track');
  }

  function exitTrackMode() {
    if (cameraMode === 'earth' && !returningToEarth) {
      resetCamera();
      return;
    }
    setCameraMode('earth');
    returningToEarth = true;
    earthBounceLight.intensity = 0;
    cameraTarget = {
      rotationX: 0.18,
      rotationY: -0.45,
      z: initialCameraPosition.z
    };
  }

  function focusCameraOnObject(object, date = new Date()) {
    inspectObject(object, date);
  }

  function getCameraMode() {
    return cameraMode;
  }

  const layers = new Map();
  const pickables = [];
  let onSelect = () => {};
  let onHover = null;
  let onOrientationChange = null;
  let dragged = false;
  let pointerDown = null;
  let rotationX = 0.18;
  let rotationY = -0.45;
  let currentWidth = width;
  let currentHeight = height;

  function toSceneVector(position) {
    return new THREE.Vector3(position.x * WORLD_SCALE, position.z * WORLD_SCALE, -position.y * WORLD_SCALE);
  }

  function addOrbitLine(points, color = 0x61d5e8, opacity = 0.65, parent = root, closed = false) {
    const vectors = points.map(toSceneVector).filter((point) => point.toArray().every(Number.isFinite));
    if (vectors.length < 2) return null;
    const geometry = new THREE.BufferGeometry().setFromPoints(vectors);
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    const line = closed
      ? new THREE.LineLoop(geometry, material)
      : new THREE.Line(geometry, material);
    line.renderOrder = 2;
    parent.add(line);
    return line;
  }

  function addDashedOrbitLine(points, color = 0xdbeafe, opacity = 0.78, parent = root, dashSize = 0.14, gapSize = 0.11) {
    const vectors = points.map(toSceneVector).filter((point) => point.toArray().every(Number.isFinite));
    if (vectors.length < 2) return null;
    const geometry = new THREE.BufferGeometry().setFromPoints(vectors);
    const material = new THREE.LineDashedMaterial({
      color,
      transparent: true,
      opacity,
      dashSize,
      gapSize,
      depthWrite: false
    });
    const line = new THREE.Line(geometry, material);
    line.computeLineDistances();
    line.renderOrder = 2;
    parent.add(line);
    return line;
  }

  function addLayer(name, altitudeKm, color, visible = true) {
    const radius = (EARTH_RADIUS_KM + altitudeKm) * WORLD_SCALE;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 36, 20),
      new THREE.MeshBasicMaterial({
        color,
        wireframe: true,
        transparent: true,
        opacity: 0.052,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    mesh.name = name;
    mesh.visible = visible;
    mesh.renderOrder = 2;
    root.add(mesh);
    layers.set(name, mesh);
    return mesh;
  }

  function addMarker(object, color = 0x70d9eb, size = 1) {
    const marker = new THREE.Group();
    const { group: modelGroup } = spacecraftLib.buildModel(object);
    modelGroup.traverse((n) => { n.userData.sharedMaterial = true; });
    marker.add(modelGroup);

    const ring = buildReticleRing(color, 0.11, 0.128);
    marker.add(ring);

    marker.scale.setScalar(size);
    marker.userData.object = object;

    const selectMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.115 * size, 10, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    selectMesh.userData.object = object;
    marker.add(selectMesh);

    root.add(marker);
    pickables.push(selectMesh);
    return marker;
  }

  const raycaster = new THREE.Raycaster();
  raycaster.params.Line.threshold = 0.05;
  raycaster.params.Points.threshold = 0.08;
  const pointer = new THREE.Vector2();

  function pickAtClientPos(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    pointer.x = ((clientX - bounds.left) / bounds.width) * 2 - 1;
    pointer.y = -((clientY - bounds.top) / bounds.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);

    // Compute distance to Earth surface so far-side occluded satellites are never picked
    const earthHitDist = raycaster.ray.intersectSphere(_earthSphere, _earthHitPoint)
      ? raycaster.ray.origin.distanceTo(_earthHitPoint)
      : Infinity;

    if (pickables.length) {
      const hit = raycaster.intersectObjects(pickables, false)[0];
      if (hit?.object?.userData?.object && hit.distance <= earthHitDist + 0.05) {
        return { object: hit.object.userData.object, point: hit.point };
      }
    }

    if (popPoints && popAlphas && popDensityRanks) {
      const camDist = camera.position.distanceTo(_earthCenterWorld);
      raycaster.params.Points.threshold = THREE.MathUtils.clamp(
        camDist * 0.011 * markerOptions.sizeScale * (markerOptions.enhancedVisibility ? 1.35 : 1.0),
        0.025,
        0.22
      );
      const hits = raycaster.intersectObject(popPoints, false);
      const dLimit = markerOptions.density;
      for (const hit of hits) {
        if (hit.distance > earthHitDist + 0.02) break;
        const idx = hit.index;
        if (
          idx !== undefined &&
          popAlphas[idx] > 0.05 &&
          popValidFlags[idx] &&
          popDensityRanks[idx] <= dLimit &&
          popObjects[idx]
        ) {
          return { object: popObjects[idx], index: idx, point: hit.point };
        }
      }
    }
    return null;
  }

  function handlePointerDown(event) {
    pointerDown = { x: event.clientX, y: event.clientY };
    dragged = false;
    cameraTarget = null;
    cancelEntryFlight(true);
    try { canvas.setPointerCapture(event.pointerId); } catch {}
  }

  function handlePointerMove(event) {
    if (pointerDown) {
      const dx = event.clientX - pointerDown.x;
      const dy = event.clientY - pointerDown.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragged = true;
      if (cameraMode === 'track') {
        trackYaw -= dx * 0.008;
        trackPitch = THREE.MathUtils.clamp(trackPitch + dy * 0.006, -Math.PI * 0.44, Math.PI * 0.44);
      } else {
        rotationY += dx * 0.006;
        rotationX = THREE.MathUtils.clamp(rotationX + dy * 0.004, -Math.PI * 0.48, Math.PI * 0.48);
      }
      pointerDown = { x: event.clientX, y: event.clientY };
      if (onHover) onHover(null);
      hoverRing.visible = false;
      return;
    }

    if (onHover) {
      const now = performance.now();
      if (now - lastHoverCheckMs < 48) return;
      lastHoverCheckMs = now;
      const picked = pickAtClientPos(event.clientX, event.clientY);
      const bounds = canvas.getBoundingClientRect();
      if (picked) {
        hoveredObject = picked.object;
        _localHitPoint.copy(picked.point);
        root.worldToLocal(_localHitPoint);
        hoverRing.position.copy(_localHitPoint);
        hoverRing.material.color.setHex(getObjectColorHex(picked.object));
        hoverRing.visible = true;
        hoverRing.lookAt(camera.position);
        canvas.style.cursor = 'pointer';
        onHover({
          object: picked.object,
          x: event.clientX - bounds.left,
          y: event.clientY - bounds.top
        });
      } else if (hoveredObject) {
        hoveredObject = null;
        hoverRing.visible = false;
        canvas.style.cursor = 'grab';
        onHover(null);
      }
    }
  }

  function handlePointerLeave() {
    hoveredObject = null;
    hoverRing.visible = false;
    if (onHover) onHover(null);
  }

  function handlePointerUp(event) {
    pointerDown = null;
    if (!dragged) {
      const picked = pickAtClientPos(event.clientX, event.clientY);
      if (picked?.object) onSelect(picked.object);
    }
  }

  function handlePointerCancel() {
    pointerDown = null;
  }

  function handleWheel(event) {
    event.preventDefault();
    cameraTarget = null;
    cancelEntryFlight(true);
    if (cameraMode === 'track') {
      const scale = Math.exp(event.deltaY * 0.0012);
      trackDist = THREE.MathUtils.clamp(trackDist * scale, 0.14, 4.2);
    } else {
      camera.position.z = THREE.MathUtils.clamp(camera.position.z + event.deltaY * 0.005, earthRadius * 1.4, 34);
    }
  }

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointercancel', handlePointerCancel);
  canvas.addEventListener('wheel', handleWheel, { passive: false });

  function syncSize() {
    const nextWidth = Math.max(parentElement.clientWidth, 0);
    const nextHeight = Math.max(parentElement.clientHeight, 0);
    if (!nextWidth || !nextHeight) return;
    if (nextWidth === currentWidth && nextHeight === currentHeight) return;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
    renderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(syncSize);
  resizeObserver.observe(parentElement);

  const cloudReferenceTime = Date.UTC(2000, 0, 1, 12);
  const baseFov = camera.fov;
  let entryFlightActive = false;

  function cancelEntryFlight(restoreFovNow = false) {
    if (!entryFlightActive) return;
    entryFlightActive = false;
    if (restoreFovNow && Math.abs(camera.fov - baseFov) > 0.05) {
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }
  }

  function playEntryFlight(mode = 'visualiser') {
    if (cameraMode !== 'earth') return;
    const reduced = typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const endZ = initialCameraPosition.z;
    const endRx = mode === 'trajectory' ? 0.22 : 0.18;
    const endRy = mode === 'trajectory' ? -0.35 : -0.45;

    if (mode === 'trajectory') {
      rotationX = 0.44;
      rotationY = 0.62;
      camera.position.z = Math.min(30, endZ * 1.28);
      camera.fov = baseFov + 7;
    } else if (mode === 'traffic') {
      rotationX = 0.34;
      rotationY = -0.82;
      camera.position.z = Math.max(earthRadius * 2.1, endZ * 0.84);
      camera.fov = baseFov + 5;
    } else {
      // Visualiser: crisp approach glide sweeping across the orbital shell into Earth overview
      rotationX = 0.40;
      rotationY = -1.12;
      camera.position.z = Math.min(30, endZ * 1.52);
      camera.fov = baseFov + 9;
    }
    camera.updateProjectionMatrix();
    returningToEarth = false;
    entryFlightActive = true;
    cameraTarget = { rotationX: endRx, rotationY: endRy, z: endZ };
  }

  function resetCamera() {
    cancelEntryFlight(true);
    if (cameraMode === 'track') {
      exitTrackMode();
      return;
    }
    returningToEarth = true;
    earthBounceLight.intensity = 0;
    cameraTarget = {
      rotationX: 0.18,
      rotationY: -0.45,
      z: initialCameraPosition.z
    };
  }

  const sunLocalVector = new THREE.Vector3();
  const sunWorldVector = new THREE.Vector3();
  const cameraWorldVector = new THREE.Vector3();
  let lastRenderPerfMs = performance.now();
  let smoothFrameMs = 16.7;

  function render(date = new Date()) {
    syncSize();
    const nowPerf = performance.now();
    const dt = THREE.MathUtils.clamp((nowPerf - lastRenderPerfMs) / 1000, 0.001, 0.1);
    const rawFrameMs = nowPerf - lastRenderPerfMs;
    lastRenderPerfMs = nowPerf;
    smoothFrameMs = smoothFrameMs * 0.9 + Math.min(rawFrameMs, 250) * 0.1;

    const simulationDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();

    const elapsedCloudSeconds = (simulationDate.getTime() - cloudReferenceTime) / 1000;
    cloudDriftGroup.rotation.y = (elapsedCloudSeconds * 0.0000025) % (2 * Math.PI);
    earthFrame.rotation.y = greenwichMeanSiderealTime(simulationDate);

    const sunEci = sunDirectionEci(simulationDate);
    sunLocalVector.copy(toSceneVector(sunEci));
    if (sunLocalVector.lengthSq() < 1e-8) sunLocalVector.set(-0.6, 0.35, 0.72);
    sunLocalVector.normalize();
    sunLight.position.copy(sunLocalVector).multiplyScalar(60);
    rimLight.position.copy(sunLocalVector).negate().multiplyScalar(50);

    // Update focused object continuously every frame while tracking so motion is silky smooth at all speeds
    if (cameraMode === 'track' && focusedObject && focusedMarker) {
      updateFocusedObject(simulationDate);
    }

    if (cameraMode === 'earth' && cameraTarget) {
      const damping = entryFlightActive ? 3.8 : 6.5;
      const k = 1 - Math.exp(-damping * dt);
      const diffX = cameraTarget.rotationX - rotationX;
      let diffY = cameraTarget.rotationY - rotationY;
      while (diffY > Math.PI) diffY -= Math.PI * 2;
      while (diffY < -Math.PI) diffY += Math.PI * 2;
      const diffZ = cameraTarget.z - camera.position.z;
      rotationX += diffX * k;
      rotationY += diffY * k;
      camera.position.z += diffZ * k;
      if (entryFlightActive && Math.abs(camera.fov - baseFov) > 0.02) {
        camera.fov += (baseFov - camera.fov) * k;
        camera.updateProjectionMatrix();
      }
      if (Math.abs(diffX) < 0.001 && Math.abs(diffY) < 0.001 && Math.abs(diffZ) < 0.005) {
        rotationX = cameraTarget.rotationX;
        rotationY = cameraTarget.rotationY;
        camera.position.z = cameraTarget.z;
        if (entryFlightActive) {
          camera.fov = baseFov;
          camera.updateProjectionMatrix();
          entryFlightActive = false;
        }
        cameraTarget = null;
      }
    }

    root.rotation.x = rotationX;
    root.rotation.y = rotationY;
    root.updateMatrixWorld(true);

    if (cameraMode === 'track' && focusedMarker) {
      focusedMarker.getWorldPosition(_focusWorldPos);
      // Spherical offset around the live moving spacecraft
      const cosP = Math.cos(trackPitch);
      _tmpVecA.set(
        Math.sin(trackYaw) * cosP * trackDist,
        Math.sin(trackPitch) * trackDist,
        Math.cos(trackYaw) * cosP * trackDist
      );
      _desiredCamWorld.copy(_focusWorldPos).add(_tmpVecA);
      // Prevent camera from ever clipping beneath Earth's surface
      const earthDist = _desiredCamWorld.length();
      const minEarthDist = earthRadius * 1.022;
      if (earthDist < minEarthDist && earthDist > 1e-5) {
        _desiredCamWorld.multiplyScalar(minEarthDist / earthDist);
      }
      const k = 1 - Math.exp(-8.0 * dt);
      camera.position.lerp(_desiredCamWorld, k);
      _desiredLookWorld.copy(_focusWorldPos);
      _currentLookWorld.lerp(_desiredLookWorld, k);
      camera.lookAt(_currentLookWorld);

      // Position cool Earth-albedo bounce light on nadir side of focused spacecraft
      _tmpVecB.copy(focusedMarker.position).normalize().multiplyScalar(-0.42);
      earthBounceLight.position.copy(focusedMarker.position).add(_tmpVecB);
      earthBounceLight.intensity = 1.65;
    } else if (returningToEarth) {
      const k = 1 - Math.exp(-7.0 * dt);
      camera.position.lerp(initialCameraPosition, k);
      _currentLookWorld.lerp(_tmpVecB.set(0, 0, 0), k);
      camera.lookAt(_currentLookWorld);
      if (camera.position.distanceTo(initialCameraPosition) < 0.025 && _currentLookWorld.length() < 0.015) {
        camera.position.copy(initialCameraPosition);
        _currentLookWorld.set(0, 0, 0);
        camera.lookAt(0, 0, 0);
        returningToEarth = false;
      }
    }

    camera.updateMatrixWorld(true);

    sunLight.getWorldPosition(sunWorldVector).normalize();
    if (sunWorldVector.lengthSq() < 1e-8) sunWorldVector.set(-0.6, 0.35, 0.72).normalize();
    camera.getWorldPosition(cameraWorldVector);

    earthUniforms.uSunDirection.value.copy(sunWorldVector);
    earthUniforms.uCameraPosition.value.copy(cameraWorldVector);
    cloudUniforms.uSunDirection.value.copy(sunWorldVector);
    atmosphereMaterial.uniforms.uSunDirection.value.copy(sunWorldVector);
    atmosphereMaterial.uniforms.uCameraPosition.value.copy(cameraWorldVector);

    // Distance-dependent LOD reticle (visible from orbit, fades cleanly for crisp close-up inspection)
    if (focusedMarker && focusedReticle) {
      focusedMarker.getWorldPosition(_focusWorldPos);
      const camToObj = cameraWorldVector.distanceTo(_focusWorldPos);
      const reticleFade = THREE.MathUtils.smoothstep(camToObj, 0.52, 1.35);
      focusedReticle.visible = reticleFade > 0.02;
      if (focusedReticle.visible) {
        focusedReticle.material.opacity = reticleFade * 0.86;
        focusedReticle.lookAt(cameraWorldVector);
      }
      if (focusedNadirLine?.material) {
        focusedNadirLine.material.opacity = 0.14 + reticleFade * 0.36;
      }
      if (focusedModelBody) {
        // Slightly reduce exaggerated overview scale when inspecting closely so spacecraft fills viewport gracefully
        const baseScale = focusedModelInfo?.modelScale ?? 1.0;
        const closeFactor = THREE.MathUtils.lerp(1.0, 1.25, reticleFade);
        focusedModelBody.scale.setScalar(baseScale * closeFactor);
      }
    }
    if (hoverRing.visible) hoverRing.lookAt(cameraWorldVector);
    if (onOrientationChange) onOrientationChange({ rotationX, rotationY });

    renderer.render(scene, camera);
  }

  function getRenderStats() {
    return {
      fps: smoothFrameMs > 0 ? Math.round(1000 / smoothFrameMs) : 0,
      frameMs: Number(smoothFrameMs.toFixed(1)),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      pointsRendered: renderer.info.render.points,
      geometries: renderer.info.memory.geometries,
      sampleOrbitCount: lastSampleOrbitCount,
      isSoftwareRenderer,
      pixelRatio,
      cameraMode
    };
  }

  render(new Date());

  return {
    scene,
    root,
    camera,
    renderer,
    layers,
    toSceneVector,
    addOrbitLine,
    addDashedOrbitLine,
    addOrbitalPlane,
    addLayer,
    addMarker,
    setPopulation,
    setPopulationProgressive,
    updatePopulation,
    applyVisibilityFilter,
    getPopulationStats,
    getFailureReasons,
    getRenderStats,
    setMarkerOptions,
    getMarkerOptions,
    clearPopulation,
    setSampleOrbits,
    setSampleOrbitsVisible,
    clearSampleOrbits,
    setFocusedObject,
    getFocusedModelInfo,
    setSelectedOrbitVisible,
    setSelectedPlaneVisible,
    updateFocusedObject,
    clearFocusVisuals,
    focusCameraOnObject,
    inspectObject,
    exitTrackMode,
    getCameraMode,
    onCameraModeChange(callback) { onCameraModeChange = callback; },
    onSelect(callback) { onSelect = callback; },
    onHover(callback) { onHover = callback; },
    onOrientationChange(callback) { onOrientationChange = callback; },
    resetCamera,
    playEntryFlight,
    cancelEntryFlight,
    render,
    dispose() {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointercancel', handlePointerCancel);
      canvas.removeEventListener('wheel', handleWheel);
      clearPopulation();
      clearSampleOrbits();
      clearFocusVisuals();
      spacecraftLib.dispose();
      if (envRenderTarget) envRenderTarget.dispose();
      fallbackDayTexture.dispose();
      fallbackNightTexture.dispose();
      fallbackSpecularTexture.dispose();
      fallbackCloudTexture.dispose();
      fallbackNormalTexture.dispose();
      starSpriteTexture.dispose();
      satPointTexture.dispose();
      popMaterial.dispose();
      loadedTextures.forEach((texture) => texture.dispose());
      const disposedMaterials = new Set();
      scene.traverse((object) => {
        object.geometry?.dispose();
        if (object.userData?.sharedMaterial) return;
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.filter(Boolean).forEach((material) => {
          if (disposedMaterials.has(material)) return;
          disposedMaterials.add(material);
          material.dispose();
        });
      });
      resizeObserver.disconnect();
      renderer.dispose();
    }
  };
}
