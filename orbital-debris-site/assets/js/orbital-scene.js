import * as THREE from 'three';
import { EARTH_RADIUS_KM, greenwichMeanSiderealTime, sunDirectionEci } from './orbital-core.js';

export const WORLD_SCALE = 1.68 / EARTH_RADIUS_KM;

export function createOrbitalScene(canvas) {
  const width = Math.max(canvas.parentElement.clientWidth, 1);
  const height = Math.max(canvas.parentElement.clientHeight, 1);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = false;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.01, 200);
  camera.position.set(0, 2.4, 8.6);
  camera.lookAt(0, 0, 0);
  camera.layers.enableAll();
  const initialCameraPosition = camera.position.clone();

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const root = new THREE.Group();
  scene.add(root);
  scene.add(new THREE.AmbientLight(0x223344, 0.3));

  const sunLight = new THREE.DirectionalLight(0xffffee, 3.2);
  sunLight.position.set(-4, 3, 5);
  sunLight.castShadow = false;

  const sunTarget = new THREE.Object3D();
  sunTarget.position.set(0, 0, 0);
  root.add(sunLight, sunTarget);
  sunLight.target = sunTarget;

  const earthRadius = EARTH_RADIUS_KM * WORLD_SCALE;
  const earthFrame = new THREE.Group();
  root.add(earthFrame);
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  const dayTexture = textureLoader.load('/assets/textures/earth-blue-marble.jpg');
  dayTexture.colorSpace = THREE.SRGBColorSpace;
  dayTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const nightTexture = textureLoader.load('/assets/textures/earth-lights.png');
  nightTexture.colorSpace = THREE.SRGBColorSpace;
  nightTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const normalTexture = textureLoader.load('/assets/textures/earth-normal.jpg');
  normalTexture.wrapS = normalTexture.wrapT = THREE.RepeatWrapping;
  normalTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const specularTexture = textureLoader.load('/assets/textures/earth-specular.jpg');
  specularTexture.wrapS = specularTexture.wrapT = THREE.RepeatWrapping;
  specularTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const cloudTexture = textureLoader.load('/assets/textures/earth-clouds.png');
  cloudTexture.colorSpace = THREE.SRGBColorSpace;
  cloudTexture.wrapS = cloudTexture.wrapT = THREE.RepeatWrapping;
  cloudTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const environmentCanvas = document.createElement('canvas');
  environmentCanvas.width = 512;
  environmentCanvas.height = 256;
  const environmentContext = environmentCanvas.getContext('2d');
  const environmentGradient = environmentContext.createLinearGradient(0, 0, 0, environmentCanvas.height);
  environmentGradient.addColorStop(0, '#07101e');
  environmentGradient.addColorStop(0.48, '#314a62');
  environmentGradient.addColorStop(0.63, '#d58a60');
  environmentGradient.addColorStop(1, '#101a2a');
  environmentContext.fillStyle = environmentGradient;
  environmentContext.fillRect(0, 0, environmentCanvas.width, environmentCanvas.height);
  const envMapTexture = new THREE.CanvasTexture(environmentCanvas);
  envMapTexture.mapping = THREE.EquirectangularReflectionMapping;
  envMapTexture.colorSpace = THREE.SRGBColorSpace;
  const envMap = pmremGenerator.fromEquirectangular(envMapTexture).texture;
  envMapTexture.dispose();
  scene.environment = envMap;

  const earthMaterial = new THREE.MeshPhysicalMaterial({
    map: dayTexture,
    normalMap: normalTexture,
    normalScale: new THREE.Vector2(0.08, 0.08),
    specularIntensityMap: specularTexture,
    specularIntensity: 0.24,
    roughness: 0.9,
    metalness: 0.02,
    envMap: envMap,
    envMapIntensity: 0.35,
  });

  earthMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.nightTexture = { value: nightTexture };
    shader.uniforms.dayTexture = { value: dayTexture };
    shader.uniforms.cloudTexture = { value: cloudTexture };
    shader.uniforms.cloudRotation = { value: 0 };
    shader.uniforms.sunDirection = { value: new THREE.Vector3() };
    shader.uniforms.earthRadius = { value: earthRadius };
    shader.vertexShader = `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      varying vec2 vUv;
      ${shader.vertexShader}
    `.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
      vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
      vUv = uv;
      `
    );
    shader.fragmentShader = `
      uniform sampler2D nightTexture;
      uniform sampler2D dayTexture;
      uniform sampler2D cloudTexture;
      uniform float cloudRotation;
      uniform vec3 sunDirection;
      uniform float earthRadius;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      varying vec2 vUv;
      ${shader.fragmentShader}
    `.replace(
      '#include <map_fragment>',
      `
      #include <map_fragment>
      vec3 earthWorldNormal = normalize(vWorldNormal);
      float sunDot = dot(earthWorldNormal, normalize(sunDirection));
      float terminator = smoothstep(-0.08, 0.08, sunDot);
      vec3 dayColor = texture2D(dayTexture, vUv).rgb;
      vec3 nightColor = texture2D(nightTexture, vUv).rgb * 2.5;
      float cloudCover = texture2D(cloudTexture, vec2(fract(vUv.x + cloudRotation), vUv.y)).r;
      dayColor *= 1.0 - cloudCover * 0.12;
      vec3 albedo = mix(nightColor, dayColor, terminator);
      diffuseColor.rgb = albedo;
      `
    );
    earthMaterial.userData.shader = shader;
  };

  const earthGeometry = new THREE.SphereGeometry(earthRadius, 128, 128);
  const earth = new THREE.Mesh(earthGeometry, earthMaterial);
  earth.castShadow = true;
  earth.receiveShadow = true;
  earthFrame.add(earth);

  const atmosphereRadius = earthRadius * 1.015;
  const atmosphereGeometry = new THREE.SphereGeometry(atmosphereRadius, 128, 96);
  const atmosphereMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uCameraPosition: { value: new THREE.Vector3() },
      uSunDirection: { value: new THREE.Vector3() },
      uEarthRadius: { value: earthRadius },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      varying vec3 vWorldNormal;
      void main() {
        vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uCameraPosition;
      uniform vec3 uSunDirection;
      uniform float uEarthRadius;
      varying vec3 vWorldPosition;
      varying vec3 vWorldNormal;

      void main() {
        vec3 normal = normalize(vWorldNormal);
        vec3 viewDirection = normalize(uCameraPosition - vWorldPosition);
        float horizon = pow(1.0 - max(dot(normal, viewDirection), 0.0), 3.0);
        float sunlit = smoothstep(-0.18, 0.22, dot(normal, normalize(uSunDirection)));
        float viewSun = max(dot(viewDirection, normalize(uSunDirection)), 0.0);
        vec3 blueScatter = vec3(0.07, 0.25, 0.72) * (0.65 + 0.35 * viewSun);
        vec3 twilight = vec3(0.82, 0.34, 0.12) * (1.0 - abs(dot(normal, normalize(uSunDirection))));
        vec3 color = mix(blueScatter * 0.28, blueScatter + twilight * 0.12, sunlit);
        float alpha = horizon * mix(0.035, 0.32, sunlit);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    side: THREE.BackSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const atmosphere = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
  earthFrame.add(atmosphere);

  const cloudDriftGroup = new THREE.Group();
  earthFrame.add(cloudDriftGroup);
  const cloudGeometry = new THREE.SphereGeometry(earthRadius * 1.006, 128, 96);
  const cloudMaterial = new THREE.MeshStandardMaterial({
    map: cloudTexture,
    alphaMap: cloudTexture,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    roughness: 1,
    metalness: 0,
  });
  const clouds = new THREE.Mesh(cloudGeometry, cloudMaterial);
  cloudDriftGroup.add(clouds);

  const starCount = 4000;
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const random = (() => {
    let seed = 42017;
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  })();

  for (let i = 0; i < starCount; i++) {
    const radius = 12 + random() * 28;
    const theta = random() * Math.PI * 2;
    const phi = Math.acos(2 * random() - 1);
    starPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    starPositions[i * 3 + 2] = radius * Math.cos(phi);

    const temp = 3000 + random() * 7000;
    const t = temp / 10000;
    let r, g, b;
    if (t <= 0.66) {
      r = 1.0;
      g = t * 1.5;
      b = 0.0;
    } else {
      r = 1.0;
      g = 1.0;
      b = (t - 0.66) * 2.94;
    }
    starColors[i * 3] = r;
    starColors[i * 3 + 1] = g;
    starColors[i * 3 + 2] = b;
    starSizes[i] = 0.015 + random() * 0.035;
  }

  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
  starGeometry.setAttribute('size', new THREE.BufferAttribute(starSizes, 1));
  const starMaterial = new THREE.PointsMaterial({
    size: 0.03,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    sizeAttenuation: true,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeometry, starMaterial);
  stars.renderOrder = -1;
  root.add(stars);

  const sunGeometry = new THREE.SphereGeometry(earthRadius * 0.01, 32, 32);
  const sunMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffee,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const sunMesh = new THREE.Mesh(sunGeometry, sunMaterial);
  root.add(sunMesh);

  const layers = new Map();
  const pickables = [];
  let onSelect = () => {};
  let dragged = false;
  let pointerDown = null;
  let rotationX = 0;
  let rotationY = 0;

  function toSceneVector(position) {
    return new THREE.Vector3(position.x * WORLD_SCALE, position.z * WORLD_SCALE, -position.y * WORLD_SCALE);
  }

  function addOrbitLine(points, color = 0x61d5e8, opacity = 0.56, parent = root, closed = false) {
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
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false })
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
      const geomCount = 2 + Math.floor(random() * 3);
      for (let g = 0; g < geomCount; g++) {
        const debrisGeom = new THREE.IcosahedronGeometry(0.012 * size * (0.6 + random() * 0.8), 0);
        const pos = debrisGeom.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const factor = 0.5 + random() * 1.0;
          pos.setXYZ(i, pos.getX(i) * factor, pos.getY(i) * factor, pos.getZ(i) * factor);
        }
        debrisGeom.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(0.05 + random() * 0.1, 0.1, 0.3 + random() * 0.3),
          metalness: 0.6 + random() * 0.4,
          roughness: 0.2 + random() * 0.5,
          flatShading: true,
          envMap: envMap,
          envMapIntensity: 1.2,
        });
        const piece = new THREE.Mesh(debrisGeom, mat);
        piece.position.set(
          (random() - 0.5) * 0.02,
          (random() - 0.5) * 0.02,
          (random() - 0.5) * 0.02
        );
        piece.rotation.set(random() * Math.PI, random() * Math.PI, random() * Math.PI);
        piece.castShadow = true;
        marker.add(piece);
      }
    } else {
      const bodyGeom = new THREE.BoxGeometry(0.018, 0.014, 0.014);
      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: 0xb8c0cc,
        metalness: 0.9,
        roughness: 0.15,
        envMap: envMap,
        envMapIntensity: 1.5,
        clearcoat: 0.3,
        clearcoatRoughness: 0.05,
      });
      const body = new THREE.Mesh(bodyGeom, bodyMat);
      body.castShadow = true;
      body.receiveShadow = true;
      marker.add(body);

      const panelGeom = new THREE.BoxGeometry(0.032, 0.0015, 0.02);
      const panelMat = new THREE.MeshPhysicalMaterial({
        color: 0x0a1a3a,
        metalness: 0.3,
        roughness: 0.1,
        side: THREE.DoubleSide,
        envMap: envMap,
        envMapIntensity: 2.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.01,
      });
      const leftPanel = new THREE.Mesh(panelGeom, panelMat);
      leftPanel.position.x = -0.027;
      leftPanel.castShadow = true;
      marker.add(leftPanel);

      const rightPanel = new THREE.Mesh(panelGeom, panelMat);
      rightPanel.position.x = 0.027;
      rightPanel.castShadow = true;
      marker.add(rightPanel);

      const antennaGeom = new THREE.CylinderGeometry(0.0008, 0.0008, 0.022, 6);
      const antennaMat = new THREE.MeshStandardMaterial({
        color: 0xd0d4d8,
        metalness: 0.95,
        roughness: 0.1,
        envMap: envMap,
        envMapIntensity: 1.5,
      });
      const antenna = new THREE.Mesh(antennaGeom, antennaMat);
      antenna.position.y = 0.014;
      antenna.castShadow = true;
      marker.add(antenna);

      const busDetailGeom = new THREE.BoxGeometry(0.01, 0.006, 0.006);
      const busDetailMat = new THREE.MeshStandardMaterial({
        color: 0x3a4a5a,
        metalness: 0.8,
        roughness: 0.3,
        envMap: envMap,
      });
      const detail = new THREE.Mesh(busDetailGeom, busDetailMat);
      detail.position.set(0, 0.008, 0.009);
      marker.add(detail);
    }

    const selectGeom = new THREE.SphereGeometry(0.03 * size, 16, 12);
    const selectMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const selectMesh = new THREE.Mesh(selectGeom, selectMat);
    selectMesh.userData.object = object;
    marker.add(selectMesh);

    marker.position.set(0, 0, 0);
    root.add(marker);
    pickables.push(selectMesh);
    return marker;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  canvas.addEventListener('pointerdown', (event) => {
    pointerDown = { x: event.clientX, y: event.clientY };
    dragged = false;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!pointerDown) return;
    const dx = event.clientX - pointerDown.x;
    const dy = event.clientY - pointerDown.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) dragged = true;
    rotationY += dx * 0.006;
    rotationX += dy * 0.004;
    pointerDown = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointerup', (event) => {
    pointerDown = null;
    if (!dragged) {
      const bounds = canvas.getBoundingClientRect();
      pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickables, false)[0];
      if (hit) onSelect(hit.object.userData.object);
    }
  });
  canvas.addEventListener('pointercancel', () => { pointerDown = null; });
  canvas.addEventListener('wheel', (event) => {
    camera.position.z = THREE.MathUtils.clamp(camera.position.z + event.deltaY * 0.004, earthRadius * 1.3, 25);
  }, { passive: true });

  const resizeObserver = new ResizeObserver(() => {
    const nextWidth = canvas.parentElement.clientWidth;
    const nextHeight = canvas.parentElement.clientHeight;
    if (!nextWidth || !nextHeight) return;
    renderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
  });
  resizeObserver.observe(canvas.parentElement);

  const cloudReferenceTime = Date.UTC(2000, 0, 1, 12);
  function resetCamera() {
    rotationX = 0;
    rotationY = 0;
    camera.position.copy(initialCameraPosition);
    camera.lookAt(0, 0, 0);
  }

  function render(date = new Date()) {
    const simulationDate = date instanceof Date && Number.isFinite(date.getTime()) ? date : new Date();
    const elapsedCloudSeconds = (simulationDate.getTime() - cloudReferenceTime) / 1000;
    cloudDriftGroup.rotation.y = (elapsedCloudSeconds * 0.0000025) % (2 * Math.PI);
    earthFrame.rotation.y = greenwichMeanSiderealTime(simulationDate);
    const localSunDirection = toSceneVector(sunDirectionEci(simulationDate)).normalize();
    sunLight.position.copy(localSunDirection.clone().multiplyScalar(85));
    sunMesh.position.copy(localSunDirection.clone().multiplyScalar(85));
    root.rotation.x = rotationX;
    root.rotation.y = rotationY;
    root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const sunWorldDirection = sunLight.getWorldPosition(new THREE.Vector3())
      .sub(sunTarget.getWorldPosition(new THREE.Vector3()))
      .normalize();
    const cameraWorldPosition = camera.getWorldPosition(new THREE.Vector3());
    atmosphereMaterial.uniforms.uCameraPosition.value.copy(cameraWorldPosition);
    atmosphereMaterial.uniforms.uSunDirection.value.copy(sunWorldDirection);
    if (earthMaterial.userData.shader) {
      earthMaterial.userData.shader.uniforms.sunDirection.value.copy(sunWorldDirection);
      earthMaterial.userData.shader.uniforms.cloudRotation.value = cloudDriftGroup.rotation.y;
    }
    renderer.render(scene, camera);
  }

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
      dayTexture.dispose();
      nightTexture.dispose();
      normalTexture.dispose();
      specularTexture.dispose();
      cloudTexture.dispose();
      envMap.dispose();
      pmremGenerator.dispose();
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
    },
  };
}
