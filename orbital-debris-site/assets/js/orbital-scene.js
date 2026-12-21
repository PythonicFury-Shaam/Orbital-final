import * as THREE from 'three';
import { EARTH_RADIUS_KM, greenwichMeanSiderealTime, sunDirectionEci } from './orbital-core.js';

export const WORLD_SCALE = 1.68 / EARTH_RADIUS_KM;

function createFallbackEarthTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const ocean = ctx.createLinearGradient(0, 0, 0, 512);
  ocean.addColorStop(0, '#1e4b6e');
  ocean.addColorStop(0.5, '#19547d');
  ocean.addColorStop(1, '#103455');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, 1024, 512);

  // Polar ice caps
  ctx.fillStyle = 'rgba(220, 234, 245, 0.72)';
  ctx.fillRect(0, 0, 1024, 28);
  ctx.fillRect(0, 480, 1024, 32);

  // Stylised placeholder continents until high-res Blue Marble finishes loading
  ctx.fillStyle = '#4e7762';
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

export function createOrbitalScene(canvas) {
  const parentElement = canvas.parentElement || document.body;
  const width = Math.max(parentElement.clientWidth, 1);
  const height = Math.max(parentElement.clientHeight, 1);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'default'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const maxTextureSize = Math.min(renderer.capabilities.maxTextureSize || 4096, 4096);
  const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy?.() || 1, 8);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 250);
  camera.position.set(0, 2.3, 8.6);
  camera.lookAt(0, 0, 0);
  const initialCameraPosition = camera.position.clone();

  const root = new THREE.Group();
  scene.add(root);

  scene.add(new THREE.AmbientLight(0x6b8aa8, 0.65));
  const sunLight = new THREE.DirectionalLight(0xfff6e8, 2.4);
  sunLight.position.set(-4, 3, 5);
  root.add(sunLight);

  const earthRadius = EARTH_RADIUS_KM * WORLD_SCALE;
  const earthFrame = new THREE.Group();
  root.add(earthFrame);

  const fallbackDayTexture = createFallbackEarthTexture();
  const fallbackNightTexture = createSolidTexture(0, 0, 0, 255);
  const fallbackSpecularTexture = createSolidTexture(40, 40, 40, 255);
  const fallbackCloudTexture = createSolidTexture(0, 0, 0, 255);
  const starSpriteTexture = createStarSpriteTexture();

  const earthUniforms = {
    uDayMap: { value: fallbackDayTexture },
    uNightMap: { value: fallbackNightTexture },
    uSpecularMap: { value: fallbackSpecularTexture },
    uSunDirection: { value: new THREE.Vector3(-0.6, 0.35, 0.72).normalize() },
    uCameraPosition: { value: camera.position.clone() },
    uHasNightMap: { value: 0.0 }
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

  // Earth ShaderMaterial: self-contained WebGL1/WebGL2 GLSL, immune to internal Three.js chunk changes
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
      uniform vec3 uSunDirection;
      uniform vec3 uCameraPosition;
      uniform float uHasNightMap;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(length(uSunDirection) > 0.0001 ? uSunDirection : vec3(-0.6, 0.35, 0.72));
        vec3 V = normalize(uCameraPosition - vWorldPosition);
        vec3 H = normalize(L + V);

        float ndl = dot(N, L);
        float dayFactor = smoothstep(-0.18, 0.22, ndl);
        float diffuse = max(ndl, 0.0);

        vec3 dayColor = texture2D(uDayMap, vUv).rgb;
        vec3 nightLights = texture2D(uNightMap, vUv).rgb * uHasNightMap;
        float specMask = texture2D(uSpecularMap, vUv).r;

        // Sunlit day side with soft ambient fill so continents remain readable near the terminator
        vec3 litDay = dayColor * (0.14 + 0.96 * diffuse);

        // Specular solar glint across oceans
        float spec = pow(max(dot(N, H), 0.0), 38.0) * specMask * dayFactor * 0.42;
        litDay += vec3(0.75, 0.88, 1.0) * spec;

        // Warm amber city lights glowing on the night hemisphere + subtle earthshine
        vec3 nightSide = dayColor * 0.11 + nightLights * vec3(1.15, 0.88, 0.56) * 1.45;

        // Soft twilight band along the terminator
        float twilight = exp(-pow(ndl * 6.5, 2.0));
        vec3 twilightTint = vec3(0.42, 0.22, 0.14) * twilight * 0.22;

        // Subtle atmospheric limb sheen on the sphere itself
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
        vec3 limbColor = mix(vec3(0.10, 0.28, 0.52), vec3(0.28, 0.68, 0.98), dayFactor);
        vec3 color = mix(nightSide, litDay, dayFactor) + twilightTint + limbColor * fresnel * (0.28 + 0.52 * dayFactor);

        gl_FragColor = vec4(color, 1.0);
      }
    `
  });

  const earthGeometry = new THREE.SphereGeometry(earthRadius, 96, 72);
  const earth = new THREE.Mesh(earthGeometry, earthMaterial);
  earthFrame.add(earth);

  // Drifting cloud layer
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
        float sun = smoothstep(-0.22, 0.28, dot(N, L));
        float cover = texture2D(uCloudMap, vUv).r;
        float alpha = cover * mix(0.08, 0.42, sun);
        vec3 color = mix(vec3(0.20, 0.28, 0.38), vec3(0.95, 0.98, 1.0), sun);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.008, 72, 54), cloudMaterial);
  cloudDriftGroup.add(clouds);

  // Outer atmospheric halo (BackSide with inverted normal so edge fades outward cleanly)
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
        // On BackSide, dot(-N, V) is 0 at the outer shell edge and peaks inward behind Earth's horizon
        float glow = pow(clamp(dot(-N, V) * 1.35, 0.0, 1.0), 3.2);
        float sunlit = smoothstep(-0.25, 0.35, dot(N, L));
        vec3 dayAtmo = vec3(0.28, 0.68, 1.0);
        vec3 nightAtmo = vec3(0.10, 0.25, 0.45);
        vec3 color = mix(nightAtmo, dayAtmo, sunlit);
        gl_FragColor = vec4(color, glow * mix(0.25, 0.85, sunlit));
      }
    `,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const atmosphere = new THREE.Mesh(new THREE.SphereGeometry(earthRadius * 1.11, 72, 54), atmosphereMaterial);
  earthFrame.add(atmosphere);

  // Load high-resolution planetary textures asynchronously; fallback globe is visible immediately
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
  loadTexture('/assets/textures/earth-clouds.png', { colorSpace: THREE.NoColorSpace, wrap: true }, (texture) => {
    cloudUniforms.uCloudMap.value = texture;
  });

  // Crisp deterministic starfield
  const random = (() => {
    let seed = 42017;
    return () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  })();

  const starCount = 2600;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const radius = 26 + random() * 55;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    starPositions[i * 3 + 2] = radius * Math.cos(phi);

    const tint = random();
    if (tint < 0.25) {
      starColors[i * 3] = 0.78;
      starColors[i * 3 + 1] = 0.88;
      starColors[i * 3 + 2] = 1.0;
    } else if (tint < 0.45) {
      starColors[i * 3] = 1.0;
      starColors[i * 3 + 1] = 0.90;
      starColors[i * 3 + 2] = 0.76;
    } else {
      const b = 0.72 + random() * 0.28;
      starColors[i * 3] = b;
      starColors[i * 3 + 1] = b;
      starColors[i * 3 + 2] = b;
    }
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  const starMaterial = new THREE.PointsMaterial({
    size: 0.38,
    map: starSpriteTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.9,
    sizeAttenuation: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.renderOrder = -1;
  root.add(stars);

  const layers = new Map();
  const pickables = [];
  let onSelect = () => {};
  let dragged = false;
  let pointerDown = null;
  let rotationX = 0.16;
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
    line.renderOrder = 1;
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
        opacity: 0.085,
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
    marker.userData.object = object;

    if (object.category === 'debris') {
      const debrisGeom = new THREE.IcosahedronGeometry(0.024 * size, 0);
      const debrisMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.55,
        metalness: 0.45,
        roughness: 0.4,
        flatShading: true
      });
      marker.add(new THREE.Mesh(debrisGeom, debrisMat));
    } else {
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.036 * size, 12, 10),
        new THREE.MeshBasicMaterial({ color })
      );
      marker.add(beacon);

      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(0.062 * size, 12, 10),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      marker.add(halo);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.032 * size, 0.024 * size, 0.024 * size),
        new THREE.MeshStandardMaterial({ color: 0xe6edf5, metalness: 0.65, roughness: 0.3 })
      );
      const panelMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.35,
        metalness: 0.4,
        roughness: 0.35,
        side: THREE.DoubleSide
      });
      const panelGeom = new THREE.BoxGeometry(0.056 * size, 0.004 * size, 0.028 * size);
      const leftPanel = new THREE.Mesh(panelGeom, panelMat);
      leftPanel.position.x = -0.046 * size;
      const rightPanel = new THREE.Mesh(panelGeom, panelMat);
      rightPanel.position.x = 0.046 * size;
      marker.add(body, leftPanel, rightPanel);
    }

    const selectMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.08 * size, 12, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    selectMesh.userData.object = object;
    marker.add(selectMesh);

    root.add(marker);
    pickables.push(selectMesh);
    return marker;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  canvas.addEventListener('pointerdown', (event) => {
    pointerDown = { x: event.clientX, y: event.clientY };
    dragged = false;
    try { canvas.setPointerCapture(event.pointerId); } catch {}
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointerDown) return;
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) dragged = true;
    rotationY += dx * 0.006;
    rotationX = THREE.MathUtils.clamp(rotationX + dy * 0.004, -Math.PI * 0.48, Math.PI * 0.48);
    pointerDown = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', (event) => {
    pointerDown = null;
    if (!dragged) {
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickables, false)[0];
      if (hit) onSelect(hit.object.userData.object);
    }
  });
  canvas.addEventListener('pointercancel', () => { pointerDown = null; });
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    camera.position.z = THREE.MathUtils.clamp(camera.position.z + event.deltaY * 0.004, earthRadius * 1.45, 28);
  }, { passive: false });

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
  function resetCamera() {
    rotationX = 0.16;
    rotationY = -0.45;
    camera.position.copy(initialCameraPosition);
    camera.lookAt(0, 0, 0);
  }

  const sunLocalVector = new THREE.Vector3();
  const sunWorldVector = new THREE.Vector3();
  const cameraWorldVector = new THREE.Vector3();

  function render(date = new Date()) {
    syncSize();
    const simulationDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
    const elapsedCloudSeconds = (simulationDate.getTime() - cloudReferenceTime) / 1000;
    cloudDriftGroup.rotation.y = (elapsedCloudSeconds * 0.0000025) % (2 * Math.PI);
    earthFrame.rotation.y = greenwichMeanSiderealTime(simulationDate);

    const sunEci = sunDirectionEci(simulationDate);
    sunLocalVector.copy(toSceneVector(sunEci));
    if (sunLocalVector.lengthSq() < 1e-8) sunLocalVector.set(-0.6, 0.35, 0.72);
    sunLocalVector.normalize();
    sunLight.position.copy(sunLocalVector).multiplyScalar(60);

    root.rotation.x = rotationX;
    root.rotation.y = rotationY;
    root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);

    sunLight.getWorldPosition(sunWorldVector).normalize();
    if (sunWorldVector.lengthSq() < 1e-8) sunWorldVector.set(-0.6, 0.35, 0.72).normalize();
    camera.getWorldPosition(cameraWorldVector);

    earthUniforms.uSunDirection.value.copy(sunWorldVector);
    earthUniforms.uCameraPosition.value.copy(cameraWorldVector);
    cloudUniforms.uSunDirection.value.copy(sunWorldVector);
    atmosphereMaterial.uniforms.uSunDirection.value.copy(sunWorldVector);
    atmosphereMaterial.uniforms.uCameraPosition.value.copy(cameraWorldVector);

    renderer.render(scene, camera);
  }

  // Paint the Earth immediately so the globe is visible before async catalogs/textures arrive
  render(new Date());

  return {
    scene,
    root,
    camera,
    renderer,
    layers,
    toSceneVector,
    addOrbitLine,
    addLayer,
    addMarker,
    onSelect(callback) { onSelect = callback; },
    resetCamera,
    render,
    dispose() {
      fallbackDayTexture.dispose();
      fallbackNightTexture.dispose();
      fallbackSpecularTexture.dispose();
      fallbackCloudTexture.dispose();
      starSpriteTexture.dispose();
      loadedTextures.forEach((texture) => texture.dispose());
      const disposedMaterials = new Set();
      scene.traverse((object) => {
        object.geometry?.dispose();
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
