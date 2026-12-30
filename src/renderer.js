import * as THREE from '../vendor/three.module.js';
import { buildCourtScene, buildShuttleMesh } from './court_mesh.js';
import { buildPlayerMesh } from './player_mesh.js';
import { createVfxSystem } from './vfx.js';

// Bake only the light boxes, so animated court elements never enter the reflection map.
function createArenaEnvironment(renderer) {
  const arena = new THREE.Scene();
  arena.background = new THREE.Color(0x34435a);
  const box = new THREE.BoxGeometry();
  const overhead = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 5.6, 6) });
  const sideline = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.94, 1.35) });
  const floor = new THREE.MeshBasicMaterial({ color: 0x143c34 });

  function addBox(material, x, y, z, width, height, depth) {
    const panel = new THREE.Mesh(box, material);
    panel.position.set(x, y, z);
    panel.scale.set(width, height, depth);
    arena.add(panel);
  }

  let generator;
  try {
    // Some headless contexts expose WebGL 2 without renderable half-float textures.
    const extensions = renderer.extensions;
    if (!extensions.has('EXT_color_buffer_float') && !extensions.has('EXT_color_buffer_half_float')) {
      return null;
    }

    for (const side of [-1, 1]) {
      for (const z of [-7.2, -3.6, 0, 3.6, 7.2]) {
        addBox(overhead, side * 4.9, 9, z, 1.1, 0.12, 2.6);
      }
      addBox(sideline, side * 10, 1.5, 0, 0.1, 1.2, 19);
    }
    addBox(floor, 0, -2, 0, 18, 0.1, 24);
    generator = new THREE.PMREMGenerator(renderer);
    return generator.fromScene(arena);
  } catch (error) {
    // A failed cube capture can leave a face bound instead of the canvas.
    renderer.setRenderTarget(null);
    console.warn('Arena reflections unavailable, using direct lighting.', error);
    return null;
  } finally {
    generator?.dispose();
    box.dispose();
    overhead.dispose();
    sideline.dispose();
    floor.dispose();
  }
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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Scene & Atmospheric Fog
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1320);
  scene.fog = new THREE.FogExp2(0x0b1320, 0.0135);

  const pmremTarget = createArenaEnvironment(renderer);
  scene.environment = pmremTarget?.texture ?? null;
  scene.environmentIntensity = 0.55;
  renderer.toneMappingExposure = pmremTarget ? 1.04 : 1.12;

  // Camera
  const camera = new THREE.PerspectiveCamera(51, 390 / 844, 0.1, 120);
  scene.userData.camera = camera; // Orient VFX ribbons and flashes in both camera profiles.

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

  // Theme lighting presets synchronized with courtScene.setTheme(themeId)
  const THEME_LIGHTING = {
    open: {
      background: 0x0b1320,
      fogColor: 0x0b1320,
      fogDensity: 0.0135,
      hemiSky: 0xe0f2fe,
      hemiGround: 0x163d2d,
      hemiIntensity: 0.85,
      mainColor: 0xfffaf2,
      mainIntensity: 1.48,
      mainPos: [5.5, 16.5, 7.5],
      rimColor: 0x7dd3fc,
      rimIntensity: 0.52,
      rimPos: [-7.5, 10.5, -10.5],
      fillColor: 0xe6f7ff,
      fillIntensity: 18,
      envIntensity: 0.55,
      exposurePmrem: 1.04,
      exposureDirect: 1.12,
    },
    neon: {
      background: 0x050714,
      fogColor: 0x070a1c,
      fogDensity: 0.0165,
      hemiSky: 0x7dd3fc,
      hemiGround: 0x2a1040,
      hemiIntensity: 0.64,
      mainColor: 0xdbeafe,
      mainIntensity: 1.24,
      mainPos: [5.0, 16.0, 7.0],
      rimColor: 0xe879f9,
      rimIntensity: 0.96,
      rimPos: [-8.0, 9.5, -9.5],
      fillColor: 0x38bdf8,
      fillIntensity: 22,
      envIntensity: 0.38,
      exposurePmrem: 1.06,
      exposureDirect: 1.14,
    },
    campus: {
      background: 0x2b241d,
      fogColor: 0x3a2f24,
      fogDensity: 0.0088,
      hemiSky: 0xfff4dc,
      hemiGround: 0x8c5e34,
      hemiIntensity: 1.02,
      mainColor: 0xffe5b8,
      mainIntensity: 1.52,
      mainPos: [-7.2, 15.0, 6.2],
      rimColor: 0xffd9a0,
      rimIntensity: 0.48,
      rimPos: [8.5, 10.5, -8.5],
      fillColor: 0xfff1d6,
      fillIntensity: 14,
      envIntensity: 0.42,
      exposurePmrem: 0.98,
      exposureDirect: 1.05,
    },
  };

  function setTheme(themeId) {
    const activeTheme = courtScene.setTheme?.(themeId) || 'open';
    const preset = THEME_LIGHTING[activeTheme] || THEME_LIGHTING.open;

    if (scene.background?.isColor) {
      scene.background.setHex(preset.background);
    } else {
      scene.background = new THREE.Color(preset.background);
    }

    if (scene.fog) {
      scene.fog.color.setHex(preset.fogColor);
      if ('density' in scene.fog) {
        scene.fog.density = preset.fogDensity;
      }
    }

    hemiLight.color.setHex(preset.hemiSky);
    hemiLight.groundColor.setHex(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;

    mainLight.color.setHex(preset.mainColor);
    mainLight.intensity = preset.mainIntensity;
    mainLight.position.set(preset.mainPos[0], preset.mainPos[1], preset.mainPos[2]);

    rimLight.color.setHex(preset.rimColor);
    rimLight.intensity = preset.rimIntensity;
    rimLight.position.set(preset.rimPos[0], preset.rimPos[1], preset.rimPos[2]);

    courtFill.color.setHex(preset.fillColor);
    courtFill.intensity = preset.fillIntensity;

    scene.environmentIntensity = preset.envIntensity;
    renderer.toneMappingExposure = pmremTarget ? preset.exposurePmrem : preset.exposureDirect;

    return activeTheme;
  }

  function getTheme() {
    return courtScene.getTheme?.() || 'open';
  }

  // 2. Players
  const playerColors = {
    near: { primary: 0x0ea5e9, accent: 0xf8fafc },
    far: { primary: 0xe11d48, accent: 0xf8fafc },
  };

  let nearPlayerMesh = buildPlayerMesh(THREE, {
    side: 'near',
    primaryColor: playerColors.near.primary,
    accentColor: playerColors.near.accent,
  });
  nearPlayerMesh.group.position.set(0, 0, 4.8);
  scene.add(nearPlayerMesh.group);

  let farPlayerMesh = buildPlayerMesh(THREE, {
    side: 'far',
    primaryColor: playerColors.far.primary,
    accentColor: playerColors.far.accent,
  });
  farPlayerMesh.group.position.set(0, 0, -4.8);
  scene.add(farPlayerMesh.group);

  function disposeObjectResources(root) {
    if (!root) return;
    const resources = new Set();
    root.traverse((obj) => {
      if (obj.isInstancedMesh) resources.add(obj);
      if (obj.shadow) resources.add(obj.shadow);
      if (obj.geometry) resources.add(obj.geometry);
      if (!obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) {
        if (!material || resources.has(material)) continue;
        resources.add(material);
        for (const value of Object.values(material)) {
          if (value?.isTexture) resources.add(value);
        }
      }
    });
    for (const resource of resources) resource.dispose();
  }

  function resolveColorHex(value, fallback) {
    if (value == null) return fallback;
    try {
      return new THREE.Color(value).getHex();
    } catch {
      return fallback;
    }
  }

  function setPlayerColors(side, primaryColor, accentColor) {
    const key = side === 'far' ? 'far' : 'near';
    const current = playerColors[key];
    let rawPrimary = primaryColor;
    let rawAccent = accentColor;
    if (primaryColor && typeof primaryColor === 'object' && !primaryColor.isColor) {
      rawPrimary = primaryColor.primaryColor ?? primaryColor.primary;
      rawAccent = primaryColor.accentColor ?? primaryColor.accent ?? accentColor;
    }
    const nextPrimary = resolveColorHex(rawPrimary, current.primary);
    const nextAccent = resolveColorHex(rawAccent, current.accent);
    if (nextPrimary === current.primary && nextAccent === current.accent) return;

    current.primary = nextPrimary;
    current.accent = nextAccent;

    const oldMesh = key === 'far' ? farPlayerMesh : nearPlayerMesh;
    const prevPos = oldMesh.group.position.clone();
    const prevVisible = oldMesh.group.visible;

    scene.remove(oldMesh.group);
    disposeObjectResources(oldMesh.group);

    const rebuilt = buildPlayerMesh(THREE, {
      side: key,
      primaryColor: nextPrimary,
      accentColor: nextAccent,
    });
    rebuilt.group.position.copy(prevPos);
    rebuilt.group.visible = prevVisible;
    scene.add(rebuilt.group);

    if (key === 'far') farPlayerMesh = rebuilt;
    else nearPlayerMesh = rebuilt;
  }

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

  // 4. The VFX system owns all flight trails and impact effects.
  const vfx = createVfxSystem(THREE, scene);
  let wasInFlight = false;
  let wasServing = false;
  let lastHitTime;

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

  // Only the fill glows. Keep the outlines legible against bright court reflections.
  const landingOuterMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
    toneMapped: false,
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
    toneMapped: false,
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
    toneMapped: false,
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

  // Match state is mutated in place. Compare the displayed values, not the object.
  let lastNearScore;
  let lastFarScore;
  let lastRallyCount;

  // Camera layout & smooth tracking state
  const camState = {
    width: 390,
    height: 844,
    aspect: 390 / 844,
    mode: 'portrait',
    fov: 51,
    zoomDegrees: 0,
    targetZoomDegrees: 0,
    pulseZoom: 0,
    pulsePeak: 0,
    pulseElapsed: 0,
    pulseDuration: 0.36,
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

    camera.fov = camState.fov - camState.zoomDegrees - camState.pulseZoom;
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

  function triggerPlayerSwing(side, shotType = 'clear', quality = 'good', poseHint) {
    const player = side === 'far' ? farPlayerMesh : nearPlayerMesh;
    const isBurst = quality === 'burst' || shotType === 'burst';
    const animShot = isBurst ? 'smash' : shotType;
    const animQuality = isBurst ? 'perfect' : quality;
    const animPose = poseHint ?? (isBurst ? 'jump_smash' : undefined);
    player.triggerSwing(animShot, animQuality, animPose);
  }

  function triggerAudienceCheer(intensity = 1) {
    courtScene.triggerAudienceCheer?.(intensity);
  }

  function setSlowMoFactor(factor = 1) {
    camState.targetZoomDegrees = factor < 0.8 ? 3.5 : 0;
  }

  function triggerCameraPulse(peakDegrees = 4.8, duration = 0.38) {
    const peak = Math.max(0.5, Math.min(8, Number(peakDegrees) || 4.8));
    camState.pulsePeak = Math.max(camState.pulsePeak * 0.65, peak);
    camState.pulseDuration = Math.max(0.14, Number(duration) || 0.38);
    camState.pulseElapsed = 0;
  }

  function triggerShake(intensity = 0.18, duration = 0.22) {
    const clamped = Math.max(0.02, Math.min(1.5, Number(intensity) || 0.18));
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
    const isBurst = quality === 'burst' || shotType === 'burst';
    vfx.spawnHitBurst(pos, shotType, isBurst ? 'burst' : quality);

    if (isBurst) {
      triggerShake(1.25, 0.36);
      triggerCameraPulse(5.2, 0.42);
      triggerAudienceCheer(1.35);
    } else if (quality === 'parry' || quality >= 1.15) {
      triggerShake(0.32, 0.26);
    } else if (quality === 'perfect' || (shotType === 'smash' && quality >= 0.98)) {
      triggerShake(0.28, 0.24);
    } else if (shotType === 'smash') {
      triggerShake(0.16, 0.18);
    }
  }

  function triggerSmashImpact(pos, quality = 'good') {
    if (!pos) return;
    const isBurst = quality === 'burst';
    vfx.spawnShockwave(pos, quality);
    if (isBurst) {
      triggerShake(1.4, 0.42);
      triggerCameraPulse(6.0, 0.46);
    } else {
      triggerShake(0.9, 0.3);
    }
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

  function updateCamera(frameState, dt) {
    // Ease the lens offset and burst impact pulse separately so resizing preserves zoom.
    let fovDirty = false;
    const delta = camState.targetZoomDegrees - camState.zoomDegrees;
    if (delta !== 0) {
      const response = delta > 0 ? 16 : 10;
      const alpha = Math.abs(delta) < 0.001 ? 1 : 1 - Math.exp(-dt * response);
      camState.zoomDegrees += delta * alpha;
      fovDirty = true;
    }
    if (camState.pulsePeak > 0.001) {
      camState.pulseElapsed += dt;
      const p = camState.pulseElapsed / camState.pulseDuration;
      if (p >= 1) {
        camState.pulsePeak = 0;
        camState.pulseZoom = 0;
      } else {
        const attack = 0.18;
        const env = p < attack
          ? p / attack
          : Math.pow(1 - (p - attack) / (1 - attack), 2.1);
        const modeScale = camState.mode === 'portrait' ? 0.62 : 1;
        camState.pulseZoom = camState.pulsePeak * env * modeScale;
      }
      fovDirty = true;
    }
    if (fovDirty) {
      camera.fov = camState.fov - camState.zoomDegrees - camState.pulseZoom;
      camera.updateProjectionMatrix();
    }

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
        const strength = shakeState.intensity * decay;
        const t = elapsedTime * 58;
        // At full zoom the portrait sidelines have only a few pixels to spare.
        // Pitch the view for impact and keep translation and roll small.
        const portrait = camState.mode === 'portrait';
        const amp = portrait ? strength * 0.06 : strength;
        if (portrait) {
          camState.currentLookAt.y += Math.cos(t * 1.47) * strength * 0.5;
        }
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
    const rawDt = Number(frameState.dt);
    const dt = Number.isFinite(rawDt) ? THREE.MathUtils.clamp(rawDt, 0, 0.05) : 1 / 60;
    elapsedTime += dt;

    const { nearPlayer, farPlayer, shuttle, landing, hitWindow, matchState } = frameState;

    const near = matchState?.score?.near ?? 0;
    const far = matchState?.score?.far ?? 0;
    const rallyCount = matchState?.rallyCount ?? 0;
    if (near !== lastNearScore || far !== lastFarScore || rallyCount !== lastRallyCount) {
      courtScene.setScoreboard?.(near, far, rallyCount);
      lastNearScore = near;
      lastFarScore = far;
      lastRallyCount = rallyCount;
    }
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

    updateCamera(frameState, dt);

    const inFlight = Boolean(shuttle?.inFlight);
    const serving = matchState?.phase === 'serve';
    // A remote serve can arrive between frames without a visible idle phase.
    const newServe = inFlight && wasInFlight && shuttle.shotType === 'serve' &&
      shuttle.hitTime !== lastHitTime;
    if ((wasInFlight && !inFlight) || (serving && !wasServing) || newServe) {
      vfx.resetTrail();
    }
    wasInFlight = inFlight;
    wasServing = serving;
    lastHitTime = shuttle?.hitTime;
    vfx.update(dt, shuttle, hitWindow);
    updateLandingIndicator(shuttle, landing, hitWindow);

    renderer.render(scene, camera);
  }

  // Reusable vector for zero-allocation 3D-to-CSS head projection
  const headProjectVec = new THREE.Vector3();

  function projectPlayerHead(side) {
    const width = Math.max(1, Number(canvas?.clientWidth) || camState.width || 390);
    const height = Math.max(1, Number(canvas?.clientHeight) || camState.height || 844);
    const playerMesh =
      side === 'far' ? farPlayerMesh : side === 'near' ? nearPlayerMesh : null;

    if (!playerMesh || !playerMesh.group) {
      return { x: width * 0.5, y: height * 0.5, visible: false };
    }

    camera.updateMatrixWorld();
    const pos = playerMesh.group.position;
    headProjectVec.set(Number(pos.x) || 0, 2.25, Number(pos.z) || 0);
    headProjectVec.project(camera);

    const x = (headProjectVec.x * 0.5 + 0.5) * width;
    const y = (-headProjectVec.y * 0.5 + 0.5) * height;
    const visible =
      headProjectVec.z >= -1 &&
      headProjectVec.z <= 1 &&
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      x >= 0 &&
      x <= width &&
      y >= 0 &&
      y <= height;

    return { x, y, visible };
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

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    vfx.dispose();
    courtScene.dispose?.();
    scene.environment = null;
    pmremTarget?.dispose();
    // Court fixtures and player parts share geometry, materials and textures.
    const resources = new Set();
    scene.traverse((obj) => {
      if (obj.isInstancedMesh) resources.add(obj);
      if (obj.shadow) resources.add(obj.shadow);
      if (obj.geometry) resources.add(obj.geometry);
      if (!obj.material) return;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) {
        if (!material || resources.has(material)) continue;
        resources.add(material);
        for (const value of Object.values(material)) {
          if (value?.isTexture) resources.add(value);
        }
      }
    });
    for (const resource of resources) resource.dispose();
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
    setPlayerColors,
    setTheme,
    getTheme,
    projectPlayerHead,
    triggerPlayerSwing,
    triggerHitEffect,
    triggerSmashImpact,
    triggerAudienceCheer,
    setSlowMoFactor,
    triggerNetShake,
    triggerShake,
    getCameraInfo,
    dispose,
  };
}
