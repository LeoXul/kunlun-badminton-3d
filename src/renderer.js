import * as THREE from '../vendor/three.module.js';
import {
  buildCourtScene,
  buildPlayerMesh,
  buildShuttleMesh,
} from './court_mesh.js';

function createSoftGlowTexture() {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.22)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function createShadowDotTexture() {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(4, 12, 20, 0.62)');
  grad.addColorStop(0.55, 'rgba(4, 12, 20, 0.24)');
  grad.addColorStop(1, 'rgba(4, 12, 20, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function createLandingFillTexture() {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
  grad.addColorStop(0.85, 'rgba(255, 255, 255, 0.35)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

function createRibbonTrail(maxPoints, baseWidth) {
  const vertexCount = maxPoints * 2;
  const positions = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const indices = [];

  for (let i = 0; i < maxPoints - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  colAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setIndex(indices);
  geo.setDrawRange(0, 0);

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;

  const headColor = new THREE.Color(0xe0f2fe);
  const midColor = new THREE.Color(0x93c5fd);
  const tailColor = new THREE.Color(0x000000);
  const tmpDir = new THREE.Vector3();
  const tmpToCam = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();
  const tmpCol = new THREE.Color();

  function updateMesh(points, cameraPos, style, elapsed) {
    const count = points.length;
    if (count < 2) {
      geo.setDrawRange(0, 0);
      mesh.visible = false;
      return;
    }

    mesh.visible = true;
    let widthScale = 1.0;
    let jitterAmp = 0;

    if (style === 'parry') {
      headColor.setHex(0xe0faff);
      midColor.setHex(0x8b5cf6);
      tailColor.setHex(0x0891b2);
      widthScale = 1.68;
      jitterAmp = 0.055;
      mat.opacity = 0.96;
    } else if (style === 'perfect') {
      headColor.setHex(0xfffbeb);
      midColor.setHex(0xfbbf24);
      tailColor.setHex(0xea580c);
      widthScale = 1.82;
      jitterAmp = 0.018;
      mat.opacity = 0.98;
    } else if (style === 'smash') {
      headColor.setHex(0xfff7ed);
      midColor.setHex(0xfb923c);
      tailColor.setHex(0xc2410c);
      widthScale = 1.38;
      mat.opacity = 0.88;
    } else {
      headColor.setHex(0xf8fafc);
      midColor.setHex(0xbae6fd);
      tailColor.setHex(0x38bdf8);
      widthScale = 0.92;
      mat.opacity = 0.72;
    }

    for (let i = 0; i < count; i++) {
      const p = points[i];
      const t = i / (count - 1); // 0 = newest head, 1 = oldest tail

      if (i === 0) {
        tmpDir.subVectors(points[0], points[1]);
      } else if (i === count - 1) {
        tmpDir.subVectors(points[i - 1], points[i]);
      } else {
        tmpDir.subVectors(points[i - 1], points[i + 1]);
      }
      if (tmpDir.lengthSq() < 1e-6) {
        tmpDir.set(0, 0, -1);
      } else {
        tmpDir.normalize();
      }

      tmpToCam.subVectors(cameraPos, p).normalize();
      tmpSide.crossVectors(tmpDir, tmpToCam);
      if (tmpSide.lengthSq() < 1e-6) {
        tmpSide.set(1, 0, 0);
      } else {
        tmpSide.normalize();
      }

      // Taper smoothly toward the tail
      const taper = Math.pow(1 - t, 1.25);
      const halfW = baseWidth * widthScale * taper;

      // Subtle electric lightning zigzag for parry trail
      let offsetJ = 0;
      if (jitterAmp > 0 && i > 0 && i < count - 1) {
        offsetJ =
          Math.sin(i * 4.7 + elapsed * 48) * jitterAmp * (1 - t * 0.4);
      }

      const cx = p.x + tmpSide.x * offsetJ;
      const cy = p.y + tmpSide.y * offsetJ;
      const cz = p.z + tmpSide.z * offsetJ;

      const vi = i * 2;
      positions[vi * 3] = cx + tmpSide.x * halfW;
      positions[vi * 3 + 1] = cy + tmpSide.y * halfW;
      positions[vi * 3 + 2] = cz + tmpSide.z * halfW;

      positions[(vi + 1) * 3] = cx - tmpSide.x * halfW;
      positions[(vi + 1) * 3 + 1] = cy - tmpSide.y * halfW;
      positions[(vi + 1) * 3 + 2] = cz - tmpSide.z * halfW;

      // Gradient color + alpha fade into black (for additive blending)
      if (t < 0.45) {
        tmpCol.copy(headColor).lerp(midColor, t / 0.45);
      } else {
        tmpCol.copy(midColor).lerp(tailColor, (t - 0.45) / 0.55);
      }
      const fade = Math.pow(1 - t, 1.55);
      const r = tmpCol.r * fade;
      const g = tmpCol.g * fade;
      const b = tmpCol.b * fade;

      colors[vi * 3] = r;
      colors[vi * 3 + 1] = g;
      colors[vi * 3 + 2] = b;
      colors[(vi + 1) * 3] = r;
      colors[(vi + 1) * 3 + 1] = g;
      colors[(vi + 1) * 3 + 2] = b;
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    geo.setDrawRange(0, (count - 1) * 6);
  }

  return { mesh, updateMesh };
}

/**
 * Create the complete Three.js badminton renderer with portrait-first adaptive camera and hit VFX.
 */
export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(
    Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
  );
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Scene & Atmospheric Fog
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1320);
  scene.fog = new THREE.FogExp2(0x0b1320, 0.0135);

  // Camera
  const camera = new THREE.PerspectiveCamera(51, 390 / 844, 0.1, 120);

  // Lighting: bright, clear, stadium-grade lighting with soft ground shadows
  const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x163d2d, 0.85);
  hemiLight.position.set(0, 14, 0);
  scene.add(hemiLight);

  const mainLight = new THREE.DirectionalLight(0xfffaf2, 1.48);
  mainLight.position.set(5.5, 16.5, 7.5);
  mainLight.castShadow = true;
  mainLight.shadow.mapSize.width = 1024;
  mainLight.shadow.mapSize.height = 1024;
  mainLight.shadow.camera.near = 2;
  mainLight.shadow.camera.far = 36;
  mainLight.shadow.camera.left = -7.5;
  mainLight.shadow.camera.right = 7.5;
  mainLight.shadow.camera.top = 10.5;
  mainLight.shadow.camera.bottom = -10.5;
  mainLight.shadow.bias = -0.0006;
  scene.add(mainLight);

  const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.52);
  rimLight.position.set(-7.5, 10.5, -10.5);
  scene.add(rimLight);

  // Subtle court center fill for emerald clarity
  const courtFill = new THREE.PointLight(0xe6f7ff, 18, 24, 1.6);
  courtFill.position.set(0, 8.8, 0);
  scene.add(courtFill);

  // 1. Court, Net & Arena
  const courtScene = buildCourtScene(THREE);
  scene.add(courtScene.group);

  // 2. Players
  const nearPlayerMesh = buildPlayerMesh(THREE, {
    side: 'near',
    primaryColor: 0x0ea5e9,
    accentColor: 0xf8fafc,
  });
  nearPlayerMesh.group.position.set(0, 0, 4.8);
  scene.add(nearPlayerMesh.group);

  const farPlayerMesh = buildPlayerMesh(THREE, {
    side: 'far',
    primaryColor: 0xe11d48,
    accentColor: 0xf8fafc,
  });
  farPlayerMesh.group.position.set(0, 0, -4.8);
  scene.add(farPlayerMesh.group);

  // 3. Shuttlecock + Ground Shadow
  const shuttleMesh = buildShuttleMesh(THREE);
  shuttleMesh.group.position.set(0, 1.2, 4.5);
  scene.add(shuttleMesh.group);

  const shadowDotTex = createShadowDotTexture();
  const shuttleShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.55, 0.55),
    new THREE.MeshBasicMaterial({
      map: shadowDotTex,
      color: 0x000000,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  shuttleShadow.rotation.x = -Math.PI / 2;
  shuttleShadow.position.y = 0.01;
  scene.add(shuttleShadow);

  // 4. Dual-Layer Glowing Ribbon Trail (outer aura + hot bright core)
  const MAX_TRAIL_POINTS = 22;
  const trailPoints = [];
  const trailPool = Array.from({ length: MAX_TRAIL_POINTS }, () => new THREE.Vector3());
  const outerRibbon = createRibbonTrail(MAX_TRAIL_POINTS, 0.115);
  const coreRibbon = createRibbonTrail(MAX_TRAIL_POINTS, 0.044);
  scene.add(outerRibbon.mesh);
  scene.add(coreRibbon.mesh);

  let trailSampleAccum = 0;
  const lastShuttlePos = new THREE.Vector3();
  let hasLastShuttlePos = false;

  // 5. Real-Time Ground Landing Prediction Ring
  const landingGroup = new THREE.Group();
  landingGroup.visible = false;
  landingGroup.position.y = 0.016;

  const landingFillTex = createLandingFillTexture();
  const landingFillMat = new THREE.MeshBasicMaterial({
    map: landingFillTex,
    color: 0x86efac,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const landingFillDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.12, 1.12),
    landingFillMat
  );
  landingFillDisc.rotation.x = -Math.PI / 2;
  landingGroup.add(landingFillDisc);

  const landingOuterMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const landingOuterRing = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.54, 40),
    landingOuterMat
  );
  landingOuterRing.rotation.x = -Math.PI / 2;
  landingGroup.add(landingOuterRing);

  const landingInnerMat = new THREE.MeshBasicMaterial({
    color: 0x86efac,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const landingInnerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.31, 36),
    landingInnerMat
  );
  landingInnerRing.rotation.x = -Math.PI / 2;
  landingInnerRing.position.y = 0.002;
  landingGroup.add(landingInnerRing);

  // 4 rotating timing bracket ticks (highlight during perfect/parry windows)
  const tickGroup = new THREE.Group();
  tickGroup.position.y = 0.004;
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0xfde047,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.055), tickMat);
    const angle = (i * Math.PI) / 2;
    tick.position.set(Math.cos(angle) * 0.62, 0, Math.sin(angle) * 0.62);
    tick.rotation.x = -Math.PI / 2;
    tick.rotation.z = -angle;
    tickGroup.add(tick);
  }
  landingGroup.add(tickGroup);
  scene.add(landingGroup);

  // 6. Impact VFX Pools: Shockwave Rings, Flash Spheres, and Spark Particles
  const SHOCKWAVE_POOL_SIZE = 10;
  const shockwaveGeo = new THREE.RingGeometry(0.16, 0.28, 32);
  const shockwaves = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(shockwaveGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 6;
    scene.add(mesh);
    shockwaves.push({
      mesh,
      mat,
      active: false,
      age: 0,
      delay: 0,
      duration: 0.3,
      startScale: 0.4,
      endScale: 3.5,
      baseOpacity: 0.9,
    });
  }

  const FLASH_POOL_SIZE = 4;
  const flashGeo = new THREE.SphereGeometry(0.16, 12, 10);
  const flashes = [];
  for (let i = 0; i < FLASH_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(flashGeo, mat);
    mesh.visible = false;
    mesh.renderOrder = 7;
    scene.add(mesh);
    flashes.push({
      mesh,
      mat,
      active: false,
      age: 0,
      duration: 0.14,
      maxScale: 2.2,
    });
  }

  const MAX_SPARKS = 140;
  const sparkPositions = new Float32Array(MAX_SPARKS * 3);
  const sparkColors = new Float32Array(MAX_SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPosAttr = new THREE.BufferAttribute(sparkPositions, 3);
  sparkPosAttr.setUsage(THREE.DynamicDrawUsage);
  const sparkColAttr = new THREE.BufferAttribute(sparkColors, 3);
  sparkColAttr.setUsage(THREE.DynamicDrawUsage);
  sparkGeo.setAttribute('position', sparkPosAttr);
  sparkGeo.setAttribute('color', sparkColAttr);

  const glowTex = createSoftGlowTexture();
  const sparkMat = new THREE.PointsMaterial({
    size: 0.24,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  sparkPoints.renderOrder = 7;
  scene.add(sparkPoints);

  const sparks = Array.from({ length: MAX_SPARKS }, () => ({
    active: false,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    maxAge: 0.5,
    r: 1,
    g: 1,
    b: 1,
  }));
  let sparkCursor = 0;

  for (let i = 0; i < MAX_SPARKS; i++) {
    sparkPositions[i * 3 + 1] = -100;
  }

  // Camera layout & smooth tracking state
  const camState = {
    width: 390,
    height: 844,
    aspect: 390 / 844,
    mode: 'portrait',
    fov: 51,
    basePos: new THREE.Vector3(0, 11.4, 17.3),
    baseLookAt: new THREE.Vector3(0, -0.1, 0.9),
    currentPos: new THREE.Vector3(0, 11.4, 17.3),
    currentLookAt: new THREE.Vector3(0, -0.1, 0.9),
    trackX: 0,
  };

  // Screen shake state
  const shakeState = {
    intensity: 0,
    duration: 0.22,
    elapsed: 0,
  };

  let elapsedTime = 0;

  function applyCameraProfile(width, height) {
    const w = Math.max(1, Math.round(width || 390));
    const h = Math.max(1, Math.round(height || 844));
    const aspect = w / h;

    camState.width = w;
    camState.height = h;
    camState.aspect = aspect;

    if (aspect < 0.85) {
      // Portrait mobile-first framing:
      // 390x844 (aspect=0.462) keeps entire doubles court + sidelines uncropped,
      // frames both players in the upper-center, and leaves ~24-27% clean bottom touch zone.
      camState.mode = 'portrait';

      if (aspect < 0.47) {
        const narrowExtra = Math.min(8, (0.47 - aspect) * 44);
        camState.fov = 51 + narrowExtra;
        camState.basePos.set(0, 11.4, 17.3);
        camState.baseLookAt.set(0, -0.1, 0.9);
      } else {
        // Smooth transition for slightly wider portrait screens (0.47 -> 0.85)
        const t = Math.min(1, (aspect - 0.47) / (0.85 - 0.47));
        camState.fov = 51 - t * 4.5;
        camState.basePos.set(0, 11.4 - t * 1.5, 17.3 - t * 1.7);
        camState.baseLookAt.set(0, -0.1 + t * 0.35, 0.9 - t * 0.4);
      }
    } else {
      // PC Widescreen / Landscape competitive framing (1280x720, aspect=1.778)
      camState.mode = 'landscape';
      const squareBoost = aspect < 1.35 ? (1.35 - aspect) * 7.5 : 0;
      camState.fov = 46 + squareBoost;
      camState.basePos.set(0, 7.6, 14.2);
      camState.baseLookAt.set(0, 0.65, 0.1);
    }

    camera.fov = camState.fov;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    camState.currentPos.copy(camState.basePos);
    camState.currentLookAt.copy(camState.baseLookAt);
    camera.position.copy(camState.currentPos);
    camera.lookAt(camState.currentLookAt);
  }

  function resize(width, height) {
    const w = Math.max(1, Math.round(width || canvas.clientWidth || 390));
    const h = Math.max(1, Math.round(height || canvas.clientHeight || 844));
    renderer.setPixelRatio(
      Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    );
    renderer.setSize(w, h, false);
    applyCameraProfile(w, h);
  }

  function spawnShockwave(pos, colorHex, startScale, endScale, duration, delay = 0) {
    let slot = shockwaves.find((s) => !s.active);
    if (!slot) slot = shockwaves[0];
    slot.active = true;
    slot.age = -delay;
    slot.delay = delay;
    slot.duration = duration;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.baseOpacity = 0.92;
    slot.mat.color.setHex(colorHex);
    slot.mesh.position.set(pos.x, pos.y, pos.z);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.visible = delay <= 0;
  }

  function spawnFlash(pos, colorHex, maxScale, duration) {
    let slot = flashes.find((f) => !f.active);
    if (!slot) slot = flashes[0];
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.maxScale = maxScale;
    slot.mat.color.setHex(colorHex);
    slot.mesh.position.set(pos.x, pos.y, pos.z);
    slot.mesh.scale.setScalar(0.5);
    slot.mesh.visible = true;
  }

  function spawnSparks(pos, count, paletteHex, speedMin, speedMax) {
    const colorTmp = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const sp = sparks[sparkCursor];
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = speedMin + Math.random() * (speedMax - speedMin);

      sp.active = true;
      sp.x = pos.x;
      sp.y = pos.y;
      sp.z = pos.z;
      sp.vx = Math.sin(phi) * Math.cos(theta) * speed;
      sp.vy = Math.abs(Math.cos(phi)) * speed * 0.85 + 0.6;
      sp.vz = Math.sin(phi) * Math.sin(theta) * speed;
      sp.age = 0;
      sp.maxAge = 0.24 + Math.random() * 0.34;

      const hex = paletteHex[i % paletteHex.length];
      colorTmp.setHex(hex);
      sp.r = colorTmp.r;
      sp.g = colorTmp.g;
      sp.b = colorTmp.b;
    }
  }

  function triggerPlayerSwing(side, shotType = 'clear', quality = 'good') {
    if (side === 'far') {
      farPlayerMesh.triggerSwing(shotType, quality);
    } else {
      nearPlayerMesh.triggerSwing(shotType, quality);
    }
  }

  function triggerShake(intensity = 0.18, duration = 0.22) {
    const clamped = Math.max(0.02, Math.min(1.2, Number(intensity) || 0.18));
    if (clamped >= shakeState.intensity * 0.6) {
      shakeState.intensity = clamped;
      shakeState.duration = Math.max(0.08, Number(duration) || 0.22);
      shakeState.elapsed = 0;
    }
  }

  function triggerNetShake(intensity = 0.6) {
    courtScene.triggerNetShake(intensity);
    triggerShake(Math.min(0.14, (Number(intensity) || 0.5) * 0.12), 0.16);
  }

  function triggerHitEffect(pos, shotType = 'clear', quality = 'good') {
    if (!pos) return;
    const p = {
      x: Number(pos.x) || 0,
      y: Number(pos.y) || 1.2,
      z: Number(pos.z) || 0,
    };

    if (quality === 'parry') {
      // Electric cyan-violet counter burst
      spawnShockwave(p, 0x22d3ee, 0.45, 5.2, 0.38, 0);
      spawnShockwave(p, 0xa855f7, 0.35, 3.8, 0.34, 0.05);
      spawnFlash(p, 0x67e8f9, 3.4, 0.18);
      spawnSparks(p, 34, [0x67e8f9, 0x22d3ee, 0xa855f7, 0xffffff], 3.2, 9.2);
      triggerShake(0.32, 0.26);
    } else if (quality === 'perfect') {
      // Blazing golden perfect smash burst
      spawnShockwave(p, 0xfde047, 0.45, 5.4, 0.38, 0);
      spawnShockwave(p, 0xf97316, 0.35, 3.8, 0.34, 0.05);
      spawnFlash(p, 0xfef08a, 3.5, 0.18);
      spawnSparks(p, 36, [0xfef08a, 0xfbbf24, 0xf97316, 0xffffff], 3.0, 9.0);
      triggerShake(0.28, 0.24);
    } else if (shotType === 'smash') {
      // Power smash fiery ring & sparks
      spawnShockwave(p, 0xfdba74, 0.4, 3.8, 0.30, 0);
      spawnFlash(p, 0xfed7aa, 2.5, 0.14);
      spawnSparks(p, 20, [0xfdba74, 0xfb923c, 0xfff7ed], 2.4, 6.8);
      triggerShake(0.16, 0.18);
    } else {
      // Clean crisp white-cyan hit pop
      spawnShockwave(p, 0xe0f2fe, 0.32, 2.2, 0.22, 0);
      spawnFlash(p, 0xf0f9ff, 1.5, 0.1);
      spawnSparks(p, 8, [0xf8fafc, 0xbae6fd], 1.5, 4.2);
    }
  }

  function updateTrail(shuttle, dt) {
    if (!shuttle || !shuttle.pos || !shuttle.inFlight) {
      trailPoints.length = 0;
      hasLastShuttlePos = false;
      outerRibbon.updateMesh(trailPoints, camera.position, 'normal', elapsedTime);
      coreRibbon.updateMesh(trailPoints, camera.position, 'normal', elapsedTime);
      return;
    }

    const sx = Number(shuttle.pos.x) || 0;
    const sy = Number(shuttle.pos.y) || 0;
    const sz = Number(shuttle.pos.z) || 0;

    if (hasLastShuttlePos) {
      const jumpDistSq =
        (sx - lastShuttlePos.x) ** 2 +
        (sy - lastShuttlePos.y) ** 2 +
        (sz - lastShuttlePos.z) ** 2;
      if (jumpDistSq > 4.5) {
        // Shuttle teleported (e.g., reset for serve)
        trailPoints.length = 0;
      }
    }
    lastShuttlePos.set(sx, sy, sz);
    hasLastShuttlePos = true;

    let style = 'normal';
    let targetLen = 14;
    if (shuttle.quality === 'parry') {
      style = 'parry';
      targetLen = 22;
    } else if (shuttle.quality === 'perfect') {
      style = 'perfect';
      targetLen = 22;
    } else if (shuttle.shotType === 'smash') {
      style = 'smash';
      targetLen = 18;
    }

    trailSampleAccum += dt;
    const sampleStep = 1 / 75;
    if (trailPoints.length === 0) {
      const pt = trailPool[0];
      pt.set(sx, sy, sz);
      trailPoints.push(pt);
    } else if (trailSampleAccum >= sampleStep) {
      trailSampleAccum = 0;
      // Rotate pool vector to front
      const reused =
        trailPoints.length >= targetLen
          ? trailPoints.pop()
          : trailPool[trailPoints.length];
      reused.set(sx, sy, sz);
      trailPoints.unshift(reused);
      while (trailPoints.length > targetLen) {
        trailPoints.pop();
      }
    } else {
      // Always keep head pinned tightly to current shuttle position
      trailPoints[0].set(sx, sy, sz);
    }

    outerRibbon.updateMesh(trailPoints, camera.position, style, elapsedTime);
    coreRibbon.updateMesh(trailPoints, camera.position, style, elapsedTime);
  }

  function updateLandingIndicator(shuttle, landing, hitWindow) {
    if (!shuttle || !shuttle.inFlight || !landing || !Number.isFinite(landing.x) || !Number.isFinite(landing.z)) {
      landingGroup.visible = false;
      return;
    }

    landingGroup.visible = true;
    landingGroup.position.set(landing.x, 0.016, landing.z);

    const timeLeft = Math.max(0, Number(landing.time) || 0);
    const isParry = Boolean(hitWindow && hitWindow.isParryWindow);
    const isPerfect = Boolean(hitWindow && hitWindow.isPerfectWindow);
    const canHit = Boolean(hitWindow && hitWindow.canHit);
    const isOut = landing.inBounds === false;

    if (isParry) {
      const pulse = 1 + Math.sin(elapsedTime * 22) * 0.14;
      landingOuterMat.color.setHex(0x22d3ee);
      landingOuterMat.opacity = 0.98;
      landingInnerMat.color.setHex(0xc084fc);
      landingInnerMat.opacity = 0.95;
      landingFillMat.color.setHex(0x38bdf8);
      landingFillMat.opacity = 0.56;
      landingOuterRing.scale.setScalar(pulse * 1.12);
      tickMat.color.setHex(0x67e8f9);
      tickMat.opacity = 0.95;
      tickGroup.rotation.y = elapsedTime * 5.2;
    } else if (isPerfect) {
      const pulse = 1 + Math.sin(elapsedTime * 16) * 0.13;
      landingOuterMat.color.setHex(0xfacc15);
      landingOuterMat.opacity = 0.98;
      landingInnerMat.color.setHex(0xfef08a);
      landingInnerMat.opacity = 0.94;
      landingFillMat.color.setHex(0xf59e0b);
      landingFillMat.opacity = 0.52;
      landingOuterRing.scale.setScalar(pulse * 1.08);
      tickMat.color.setHex(0xfde047);
      tickMat.opacity = 0.92;
      tickGroup.rotation.y = -elapsedTime * 3.4;
    } else if (canHit) {
      const pulse = 1 + Math.sin(elapsedTime * 10) * 0.06;
      landingOuterMat.color.setHex(0x34d399);
      landingOuterMat.opacity = 0.9;
      landingInnerMat.color.setHex(0xa7f3d0);
      landingInnerMat.opacity = 0.85;
      landingFillMat.color.setHex(0x10b981);
      landingFillMat.opacity = 0.36;
      landingOuterRing.scale.setScalar(pulse);
      tickMat.opacity = 0.35;
      tickMat.color.setHex(0x6ee7b7);
      tickGroup.rotation.y = elapsedTime * 1.4;
    } else if (isOut) {
      landingOuterMat.color.setHex(0xf87171);
      landingOuterMat.opacity = 0.62;
      landingInnerMat.color.setHex(0xfca5a5);
      landingInnerMat.opacity = 0.52;
      landingFillMat.color.setHex(0xef4444);
      landingFillMat.opacity = 0.22;
      landingOuterRing.scale.setScalar(0.96);
      tickMat.opacity = 0;
    } else {
      landingOuterMat.color.setHex(0xe2f8ef);
      landingOuterMat.opacity = 0.78;
      landingInnerMat.color.setHex(0x86efac);
      landingInnerMat.opacity = 0.72;
      landingFillMat.color.setHex(0x4ade80);
      landingFillMat.opacity = 0.26;
      landingOuterRing.scale.setScalar(1.0);
      tickMat.opacity = 0;
    }

    // Inner converging timing ring shrinks smoothly as landing time approaches 0
    const converge = Math.max(0.28, Math.min(1.55, 0.28 + timeLeft * 1.05));
    landingInnerRing.scale.setScalar(converge);
  }

  function updateVfx(dt) {
    // Update shockwave rings (always face camera for crisp readability)
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      const sw = shockwaves[i];
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age < 0) continue;
      sw.mesh.visible = true;
      const t = sw.age / sw.duration;
      if (t >= 1) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const easeOut = 1 - Math.pow(1 - t, 3);
      const scale = sw.startScale + (sw.endScale - sw.startScale) * easeOut;
      sw.mesh.scale.setScalar(scale);
      sw.mesh.quaternion.copy(camera.quaternion);
      sw.mat.opacity = sw.baseOpacity * (1 - t) * (1 - t);
    }

    // Update impact core flashes
    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const fl = flashes[i];
      if (!fl.active) continue;
      fl.age += dt;
      const t = fl.age / fl.duration;
      if (t >= 1) {
        fl.active = false;
        fl.mesh.visible = false;
        continue;
      }
      const s = 0.4 + fl.maxScale * Math.sin(t * Math.PI * 0.7);
      fl.mesh.scale.setScalar(s);
      fl.mat.opacity = 0.9 * (1 - t);
    }

    // Update spark particles
    let anyActive = false;
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const sp = sparks[i];
      if (!sp.active) continue;
      sparkDirty = true;
      sp.age += dt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        sparkPositions[i * 3 + 1] = -100;
        sparkColors[i * 3] = 0;
        sparkColors[i * 3 + 1] = 0;
        sparkColors[i * 3 + 2] = 0;
        continue;
      }
      anyActive = true;
      const drag = Math.exp(-dt * 3.4);
      sp.vx *= drag;
      sp.vz *= drag;
      sp.vy = sp.vy * drag - 7.5 * dt;

      sp.x += sp.vx * dt;
      sp.y = Math.max(0.03, sp.y + sp.vy * dt);
      sp.z += sp.vz * dt;

      const fade = 1 - sp.age / sp.maxAge;
      sparkPositions[i * 3] = sp.x;
      sparkPositions[i * 3 + 1] = sp.y;
      sparkPositions[i * 3 + 2] = sp.z;
      sparkColors[i * 3] = sp.r * fade;
      sparkColors[i * 3 + 1] = sp.g * fade;
      sparkColors[i * 3 + 2] = sp.b * fade;
    }

    if (sparkDirty) {
      sparkPosAttr.needsUpdate = true;
      sparkColAttr.needsUpdate = true;
    }
    sparkPoints.visible = anyActive;
  }

  function updateCamera(frameState, dt) {
    // Landscape mode: smooth subtle lateral tracking of shuttle & near player
    // Portrait mode: rock-steady centered framing so sidelines NEVER clip
    let targetTrackX = 0;
    if (camState.mode === 'landscape') {
      const sx =
        frameState && frameState.shuttle && frameState.shuttle.pos
          ? Number(frameState.shuttle.pos.x) || 0
          : 0;
      const px =
        frameState && frameState.nearPlayer
          ? Number(frameState.nearPlayer.x) || 0
          : 0;
      targetTrackX = Math.max(-1.15, Math.min(1.15, sx * 0.24 + px * 0.14));
    }

    const followAlpha = 1 - Math.exp(-dt * 4.5);
    camState.trackX += (targetTrackX - camState.trackX) * followAlpha;

    camState.currentPos.set(
      camState.basePos.x + camState.trackX,
      camState.basePos.y,
      camState.basePos.z
    );
    camState.currentLookAt.set(
      camState.baseLookAt.x + camState.trackX * 0.42,
      camState.baseLookAt.y,
      camState.baseLookAt.z
    );

    // Apply screen shake offset if active
    let rollJitter = 0;
    if (shakeState.intensity > 0.002) {
      shakeState.elapsed += dt;
      const progress = shakeState.elapsed / shakeState.duration;
      if (progress >= 1) {
        shakeState.intensity = 0;
      } else {
        const decay = (1 - progress) * (1 - progress);
        const amp = shakeState.intensity * decay;
        const t = elapsedTime * 58;
        camState.currentPos.x += Math.sin(t * 1.13) * amp;
        camState.currentPos.y += Math.cos(t * 1.47) * amp * 0.82;
        camState.currentLookAt.x += Math.sin(t * 1.13 + 0.5) * amp * 0.45;
        rollJitter = Math.sin(t * 1.7) * amp * 0.04;
      }
    }

    camera.position.copy(camState.currentPos);
    camera.lookAt(camState.currentLookAt);
    if (rollJitter !== 0) {
      camera.rotation.z += rollJitter;
    }
  }

  function render(frameState = {}) {
    const dt = Math.min(0.05, Math.max(0, Number(frameState.dt) || 1 / 60));
    elapsedTime += dt;

    const { nearPlayer, farPlayer, shuttle, landing, hitWindow } = frameState;

    // Update animated court net
    courtScene.update(dt);

    // Update players
    nearPlayerMesh.update(dt, nearPlayer || null);
    farPlayerMesh.update(dt, farPlayer || null);

    // Update shuttlecock & its ground shadow
    if (shuttle && shuttle.pos) {
      shuttleMesh.group.visible = true;
      shuttleMesh.update(shuttle);

      const sy = Math.max(0, Number(shuttle.pos.y) || 0);
      shuttleShadow.visible = true;
      shuttleShadow.position.set(
        Number(shuttle.pos.x) || 0,
        0.01,
        Number(shuttle.pos.z) || 0
      );
      const shadowScale = Math.max(0.45, 1.15 - sy * 0.11);
      shuttleShadow.scale.set(shadowScale, shadowScale, 1);
      shuttleShadow.material.opacity = Math.max(0.14, 0.52 - sy * 0.065);
    } else {
      shuttleMesh.group.visible = false;
      shuttleShadow.visible = false;
    }

    // Update camera before ribbon/billboards so they orient accurately
    updateCamera(frameState, dt);

    // Update dynamic glowing shuttle trail
    updateTrail(shuttle, dt);

    // Update real-time ground landing prediction ring
    updateLandingIndicator(shuttle, landing, hitWindow);

    // Update shockwaves, impact flash & spark particles
    updateVfx(dt);

    renderer.render(scene, camera);
  }

  function getCameraInfo() {
    return {
      mode: camState.mode,
      aspect: camState.aspect,
      fov: camera.fov,
      width: camState.width,
      height: camState.height,
      position: {
        x: camera.position.x,
        y: camera.position.y,
        z: camera.position.z,
      },
      lookAt: {
        x: camState.currentLookAt.x,
        y: camState.currentLookAt.y,
        z: camState.currentLookAt.z,
      },
    };
  }

  function dispose() {
    scene.traverse((obj) => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') {
        obj.geometry.dispose();
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map && typeof m.map.dispose === 'function') m.map.dispose();
          if (typeof m.dispose === 'function') m.dispose();
        }
      }
    });
    renderer.dispose();
  }

  // Initial responsive sizing
  const initW =
    (canvas && (canvas.clientWidth || canvas.width)) ||
    (typeof window !== 'undefined' ? window.innerWidth : 390) ||
    390;
  const initH =
    (canvas && (canvas.clientHeight || canvas.height)) ||
    (typeof window !== 'undefined' ? window.innerHeight : 844) ||
    844;
  resize(initW, initH);

  return {
    resize,
    render,
    triggerPlayerSwing,
    triggerHitEffect,
    triggerNetShake,
    triggerShake,
    getCameraInfo,
    dispose,
  };
}
