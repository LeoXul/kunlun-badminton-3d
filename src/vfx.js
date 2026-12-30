// 《羽刃：极速对决》v1.3 3D 击球特效与尾迹系统
// 纯 Three.js 程序化生成，零外网资源；所有几何体、材质、纹理与粒子在初始化时
// 一次性预分配，update / spawn 路径不创建新对象，不触发 GC。

const TRAIL_MAX_POINTS = 20;
const MAX_PARTICLES = 280;
const SHOCKWAVE_POOL_SIZE = 12;
const LIGHT_POOL_SIZE = 2;

const STYLE_NORMAL = 0;
const STYLE_SMASH = 1;
const STYLE_PERFECT = 2;
const STYLE_PARRY = 3;
const STYLE_BURST = 4;

const STRONG_SPARKS = { count: 34, speedMin: 3.2, speedMax: 9.5, spread: 0.62 };
const HIT_SPARKS = {
  [STYLE_NORMAL]: { count: 10, speedMin: 1.4, speedMax: 4.2, spread: 0.36 },
  [STYLE_SMASH]: { count: 22, speedMin: 2.6, speedMax: 7.4, spread: 0.5 },
  [STYLE_PERFECT]: STRONG_SPARKS,
  [STYLE_PARRY]: STRONG_SPARKS,
  [STYLE_BURST]: { count: STRONG_SPARKS.count * 2, speedMin: 7, speedMax: 18, spread: 0.8 },
};

const SMASH_IMPACT = {
  scale: 4.2, duration: 0.34, dustCount: 28, dustMin: 1.8, dustMax: 5.2, peak: 18, flash: 0.22,
};
const STRONG_IMPACT = {
  scale: 5.4, duration: 0.42, dustCount: 42, dustMin: 1.8, dustMax: 6.8, peak: 26, flash: 0.28,
};
const BURST_IMPACT = {
  scale: 9.6, duration: 0.56, dustCount: 64, dustMin: 4, dustMax: 12, peak: 72, flash: 0.2,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function createGlowTexture(THREE) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.68, 'rgba(255,255,255,0.20)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createVfxSystem(THREE, scene) {
  const geometries = [];
  const materials = [];
  const textures = [];
  const ownedObjects = [];

  function track(obj) {
    if (scene) scene.add(obj);
    ownedObjects.push(obj);
    return obj;
  }

  function ownGeo(geo) {
    geometries.push(geo);
    return geo;
  }

  function ownMat(mat) {
    materials.push(mat);
    return mat;
  }

  // ---------------------------------------------------------------------------
  // 配色表（全部预分配为 THREE.Color，运行期只读取分量）
  // ---------------------------------------------------------------------------
  const RIBBON_STYLES = [
    {
      head: new THREE.Color(0xf8fafc),
      mid: new THREE.Color(0xbae6fd),
      tail: new THREE.Color(0x38bdf8),
      width: 0.88,
      outerOpacity: 0.46,
      coreOpacity: 0.72,
      jitter: 0,
      points: TRAIL_MAX_POINTS - 4, // 16 帧
      haloOuter: 0xfacc15,
      haloInner: 0xfef08a,
      haloGlow: 0xfde047,
    },
    {
      head: new THREE.Color(0xfff7ed),
      mid: new THREE.Color(0xfb923c),
      tail: new THREE.Color(0xc2410c),
      width: 1.32,
      outerOpacity: 0.86,
      coreOpacity: 0.98,
      jitter: 0.008,
      points: TRAIL_MAX_POINTS - 2, // 18 帧
      haloOuter: 0xfb923c,
      haloInner: 0xfff7ed,
      haloGlow: 0xf97316,
    },
    {
      head: new THREE.Color(0xfffbeb),
      mid: new THREE.Color(0xfbbf24),
      tail: new THREE.Color(0xea580c),
      width: 1.76,
      outerOpacity: 0.96,
      coreOpacity: 1.0,
      jitter: 0.016,
      points: TRAIL_MAX_POINTS, // 20 帧
      haloOuter: 0xfacc15,
      haloInner: 0xfef08a,
      haloGlow: 0xfbbf24,
    },
    {
      head: new THREE.Color(0xe0faff),
      mid: new THREE.Color(0x8b5cf6),
      tail: new THREE.Color(0x22d3ee),
      width: 1.66,
      outerOpacity: 0.94,
      coreOpacity: 1.0,
      jitter: 0.052,
      points: TRAIL_MAX_POINTS, // 20 帧
      haloOuter: 0x22d3ee,
      haloInner: 0xa855f7,
      haloGlow: 0x67e8f9,
    },
    {
      head: new THREE.Color(0xffe455),
      mid: new THREE.Color(0xffb000),
      tail: new THREE.Color(0xff4208),
      width: 2.48,
      outerOpacity: 1,
      coreOpacity: 1,
      jitter: 0.024,
      points: TRAIL_MAX_POINTS,
      haloOuter: 0xffb000,
      haloInner: 0xffed83,
      haloGlow: 0xffc428,
    },
  ];

  const BURST_PALETTES = [
    [new THREE.Color(0xf8fafc), new THREE.Color(0xe0f2fe), new THREE.Color(0xbae6fd), new THREE.Color(0x7dd3fc)],
    [new THREE.Color(0xfff7ed), new THREE.Color(0xfdba74), new THREE.Color(0xfb923c), new THREE.Color(0xea580c)],
    [new THREE.Color(0xfffbeb), new THREE.Color(0xfde047), new THREE.Color(0xfbbf24), new THREE.Color(0xf97316)],
    [new THREE.Color(0xe0faff), new THREE.Color(0x22d3ee), new THREE.Color(0xa855f7), new THREE.Color(0xc084fc)],
    [new THREE.Color(0xffec7a), new THREE.Color(0xffbe00), new THREE.Color(0xff6400), new THREE.Color(0xff2410)],
  ];

  const DUST_PALETTES = [
    [new THREE.Color(0xdbeafe), new THREE.Color(0xa7f3d0), new THREE.Color(0xf8fafc)],
    [new THREE.Color(0xffedd5), new THREE.Color(0xfdba74), new THREE.Color(0xf8fafc)],
    [new THREE.Color(0xfef08a), new THREE.Color(0xfbbf24), new THREE.Color(0xfff7ed)],
    [new THREE.Color(0x67e8f9), new THREE.Color(0xc084fc), new THREE.Color(0xe0faff)],
    [new THREE.Color(0xfff3a3), new THREE.Color(0xffc300), new THREE.Color(0xff6200)],
  ];

  const glowTexture = createGlowTexture(THREE);
  if (glowTexture) textures.push(glowTexture);

  function classify(quality, shotType) {
    if (quality === 'burst') return STYLE_BURST;
    if (quality === 'parry') return STYLE_PARRY;
    if (quality === 'perfect') return STYLE_PERFECT;
    if (quality === 'smash') return STYLE_SMASH;
    if (typeof quality === 'number') {
      if (quality >= 1.15) return STYLE_PARRY;
      if (quality >= 0.95) return STYLE_PERFECT;
    }
    if (shotType === 'smash') return STYLE_SMASH;
    return STYLE_NORMAL;
  }

  // ---------------------------------------------------------------------------
  // 相机位置查询：优先 scene.userData.camera，其次场景中挂载的相机，最后默认视角
  // ---------------------------------------------------------------------------
  const defaultCameraPos = new THREE.Vector3(0, 11.4, 17.3);
  const cameraPos = new THREE.Vector3();
  let sceneCamera = null;
  if (scene && scene.traverse) {
    scene.traverse((obj) => {
      if (obj && obj.isCamera && !sceneCamera) sceneCamera = obj;
    });
  }

  function getCameraPos(extra) {
    let cam = scene && scene.userData ? scene.userData.camera : null;
    if (!cam && extra && extra.camera) cam = extra.camera;
    if (!cam) cam = sceneCamera;
    if (cam && cam.isCamera && typeof cam.getWorldPosition === 'function') {
      cam.getWorldPosition(cameraPos);
    } else if (cam && cam.position) {
      cameraPos.copy(cam.position);
    } else {
      cameraPos.copy(defaultCameraPos);
    }
    return cameraPos;
  }

  // ---------------------------------------------------------------------------
  // 1. 双层气浪丝带尾迹（外层宽光晕 + 内层高亮核心）
  // ---------------------------------------------------------------------------
  function createRibbon(baseWidth, renderOrder) {
    const vertexCount = TRAIL_MAX_POINTS * 2;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const indices = [];
    for (let i = 0; i < TRAIL_MAX_POINTS - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    const geo = ownGeo(new THREE.BufferGeometry());
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', colAttr);
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);

    const mat = ownMat(new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }));

    const mesh = track(new THREE.Mesh(geo, mat));
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = renderOrder;

    return { mesh, geo, mat, posAttr, colAttr, positions, colors, baseWidth };
  }

  const outerRibbon = createRibbon(0.125, 5);
  const coreRibbon = createRibbon(0.045, 6);

  // 循环缓冲：索引 0 始终是最新球位，最多保存 TRAIL_MAX_POINTS 帧
  const trailPool = [];
  for (let i = 0; i < TRAIL_MAX_POINTS; i++) trailPool.push(new THREE.Vector3());
  let trailHead = 0;
  let trailCount = 0;
  const lastTrailPos = new THREE.Vector3();
  let hasLastTrailPos = false;

  const tmpDir = new THREE.Vector3();
  const tmpToCam = new THREE.Vector3();
  const tmpSide = new THREE.Vector3();
  const tmpColor = new THREE.Color();
  const prevPoint = new THREE.Vector3();

  function trailPointAt(i) {
    return trailPool[(trailHead + i) % TRAIL_MAX_POINTS];
  }

  function pushTrailPoint(x, y, z) {
    trailHead = (trailHead - 1 + TRAIL_MAX_POINTS) % TRAIL_MAX_POINTS;
    trailPool[trailHead].set(x, y, z);
    if (trailCount < TRAIL_MAX_POINTS) trailCount++;
  }

  function resetTrail() {
    trailCount = 0;
    trailHead = 0;
    hasLastTrailPos = false;
    outerRibbon.geo.setDrawRange(0, 0);
    coreRibbon.geo.setDrawRange(0, 0);
    outerRibbon.mesh.visible = false;
    coreRibbon.mesh.visible = false;
    haloGroup.visible = false;
  }

  // ---------------------------------------------------------------------------
  // 2. 完美 / 弹反窗口脉动光环（水平环 + 面向相机环 + 柔光晕）
  // ---------------------------------------------------------------------------
  const haloGroup = track(new THREE.Group());
  haloGroup.visible = false;
  haloGroup.renderOrder = 7;

  const haloHorizMat = ownMat(new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const haloHoriz = new THREE.Mesh(ownGeo(new THREE.RingGeometry(0.23, 0.30, 48)), haloHorizMat);
  haloHoriz.rotation.x = -Math.PI / 2;
  haloHoriz.renderOrder = 7;
  haloGroup.add(haloHoriz);

  const haloFaceMat = ownMat(new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const haloFace = new THREE.Mesh(ownGeo(new THREE.RingGeometry(0.30, 0.35, 48)), haloFaceMat);
  haloFace.renderOrder = 7;
  haloGroup.add(haloFace);

  const haloGlowMat = ownMat(new THREE.MeshBasicMaterial({
    map: glowTexture,
    color: 0xfde047,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const haloGlow = new THREE.Mesh(ownGeo(new THREE.PlaneGeometry(1.15, 1.15)), haloGlowMat);
  haloGlow.renderOrder = 7;
  haloGroup.add(haloGlow);

  // ---------------------------------------------------------------------------
  // 3/4. 预分配粒子池（击球爆裂 + 落地尘埃火花共用一套 Points）
  // ---------------------------------------------------------------------------
  const particlePositions = new Float32Array(MAX_PARTICLES * 3);
  const particleColors = new Float32Array(MAX_PARTICLES * 3);
  for (let i = 0; i < MAX_PARTICLES; i++) particlePositions[i * 3 + 1] = -100;

  const particleGeo = ownGeo(new THREE.BufferGeometry());
  const particlePosAttr = new THREE.BufferAttribute(particlePositions, 3);
  const particleColAttr = new THREE.BufferAttribute(particleColors, 3);
  particlePosAttr.setUsage(THREE.DynamicDrawUsage);
  particleColAttr.setUsage(THREE.DynamicDrawUsage);
  particleGeo.setAttribute('position', particlePosAttr);
  particleGeo.setAttribute('color', particleColAttr);

  const particleMat = ownMat(new THREE.PointsMaterial({
    size: 0.19,
    map: glowTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  }));
  const particlePoints = track(new THREE.Points(particleGeo, particleMat));
  particlePoints.frustumCulled = false;
  particlePoints.visible = false;
  particlePoints.renderOrder = 8;

  const particles = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles.push({
      active: false,
      x: 0, y: -100, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, maxAge: 0.4,
      r: 1, g: 1, b: 1,
      drag: 3.4,
      gravity: 6.5,
    });
  }
  let particleCursor = 0;

  function emitParticle(x, y, z, vx, vy, vz, color, maxAge, drag, gravity) {
    const p = particles[particleCursor];
    particleCursor = (particleCursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.r = color.r; p.g = color.g; p.b = color.b;
    p.drag = drag;
    p.gravity = gravity;
  }

  // ---------------------------------------------------------------------------
  // 冲击波池（横躺地面环 + 击球点面向相机的爆裂环）
  // ---------------------------------------------------------------------------
  const shockwaveGeo = ownGeo(new THREE.RingGeometry(0.28, 0.42, 40));
  const burstWaveGeo = ownGeo(new THREE.RingGeometry(0.385, 0.42, 80));
  const shockwaves = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const mat = ownMat(new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const mesh = track(new THREE.Mesh(shockwaveGeo, mat));
    mesh.visible = false;
    mesh.renderOrder = 6;
    shockwaves.push({
      mesh,
      mat,
      active: false,
      age: 0,
      delay: 0,
      duration: 0.34,
      startScale: 0.4,
      endScale: 4.0,
      baseOpacity: 0.9,
      horizontal: true,
    });
  }

  function acquireShockwave() {
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      if (!shockwaves[i].active) return shockwaves[i];
    }
    return shockwaves[0];
  }

  function spawnRing(x, y, z, colorHex, startScale, endScale, duration, delay, opacity, horizontal, geo = shockwaveGeo) {
    const sw = acquireShockwave();
    sw.active = true;
    sw.age = -delay;
    sw.delay = delay;
    sw.duration = duration;
    sw.startScale = startScale;
    sw.endScale = endScale;
    sw.baseOpacity = opacity;
    sw.horizontal = horizontal;
    sw.mesh.geometry = geo;
    sw.mat.color.setHex(colorHex);
    sw.mat.opacity = opacity;
    sw.mesh.position.set(x, y, z);
    sw.mesh.scale.setScalar(startScale);
    sw.mesh.visible = delay <= 0;
    if (horizontal) {
      sw.mesh.rotation.set(-Math.PI / 2, 0, 0);
    } else {
      sw.mesh.quaternion.copy(billboardQuat);
    }
  }

  // ---------------------------------------------------------------------------
  // 短暂点光闪耀池
  // ---------------------------------------------------------------------------
  const lights = [];
  for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 6, 2);
    light.visible = false;
    track(light);
    lights.push({ light, active: false, age: 0, duration: 0.24, peak: 0 });
  }
  let lightCursor = 0;

  function spawnFlashLight(x, y, z, colorHex, peak, duration) {
    const slot = lights[lightCursor];
    lightCursor = (lightCursor + 1) % LIGHT_POOL_SIZE;
    slot.active = true;
    slot.age = 0;
    slot.duration = duration;
    slot.peak = peak;
    slot.light.color.setHex(colorHex);
    slot.light.position.set(x, y, z);
    slot.light.intensity = peak;
    slot.light.visible = true;
  }

  const billboardDummy = new THREE.Object3D();
  const billboardQuat = new THREE.Quaternion();

  function updateBillboardQuat(x, y, z) {
    billboardDummy.position.set(x, y, z);
    billboardDummy.lookAt(cameraPos);
    billboardQuat.copy(billboardDummy.quaternion);
  }

  const lastDir = new THREE.Vector3(0, 0.12, -1);
  let hasLastDir = false;
  let lastDirTime = -10;
  let elapsed = 0;
  let disposed = false;

  // ---------------------------------------------------------------------------
  // 击球爆裂粒子：沿出球方向锥形喷射 + 侧向气流微粒
  // ---------------------------------------------------------------------------
  const tmpU = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const tmpVel = new THREE.Vector3();

  function spawnHitBurst(pos, shotType, quality) {
    if (disposed || !pos) return;
    const x = Number(pos.x) || 0;
    const py = Number(pos.y);
    const y = Math.max(0.05, Number.isFinite(py) ? py : 1.2);
    const z = Number(pos.z) || 0;
    const style = classify(quality, shotType);
    const cfg = RIBBON_STYLES[style];
    const palette = BURST_PALETTES[style];

    const expectedSign = z >= 0 ? -1 : 1;
    let dirX = 0, dirY = 0.12, dirZ = expectedSign;
    if (hasLastDir && elapsed - lastDirTime < 0.5 && lastDir.z * expectedSign > 0.15) {
      dirX = lastDir.x; dirY = lastDir.y; dirZ = lastDir.z;
    }
    tmpDir.set(dirX, dirY, dirZ).normalize();
    if (Math.abs(tmpDir.y) > 0.92) tmpU.set(1, 0, 0);
    else tmpU.set(0, 1, 0);
    tmpV.crossVectors(tmpDir, tmpU).normalize();
    tmpU.crossVectors(tmpV, tmpDir).normalize();

    getCameraPos();
    updateBillboardQuat(x, y, z);

    const burst = style === STYLE_BURST;
    const strong = burst || style === STYLE_PERFECT || style === STYLE_PARRY;
    const { count, speedMin, speedMax, spread } = HIT_SPARKS[style];

    for (let i = 0; i < count; i++) {
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const r = Math.sqrt(Math.random()) * spread;
      const a = Math.random() * Math.PI * 2;
      const c = Math.sqrt(1 - r * r);
      const ca = Math.cos(a) * r;
      const sa = Math.sin(a) * r;
      tmpVel.set(
        tmpDir.x * c + tmpU.x * ca + tmpV.x * sa,
        tmpDir.y * c + tmpU.y * ca + tmpV.y * sa,
        tmpDir.z * c + tmpU.z * ca + tmpV.z * sa
      ).multiplyScalar(speed);

      const color = palette[(Math.random() * palette.length) | 0];
      emitParticle(
        x + (Math.random() - 0.5) * 0.08,
        y + (Math.random() - 0.5) * 0.08,
        z + (Math.random() - 0.5) * 0.08,
        tmpVel.x, tmpVel.y, tmpVel.z,
        color,
        0.22 + Math.random() * 0.28,
        3.6,
        5.2
      );
    }

    // 必杀的薄气浪率先冲出，在内层亮环消失前扫过外围。
    if (burst) {
      spawnRing(x, y, z, cfg.haloOuter, 0.6, 5.6, 0.19, 0, 1, false, burstWaveGeo);
    }
    spawnRing(
      x, y, z,
      cfg.haloInner,
      strong ? 0.35 : 0.22,
      strong ? 2.1 : 1.15,
      strong ? 0.22 : 0.16,
      0,
      strong ? 0.82 : 0.5,
      false
    );
    if (strong) {
      spawnFlashLight(x, y, z, cfg.haloGlow, burst ? 38 : 16, 0.16);
    }
  }

  // ---------------------------------------------------------------------------
  // 重杀落地冲击波：双层地面扩散环 + 放射状尘埃火花 + 点光闪耀
  // ---------------------------------------------------------------------------
  function spawnShockwave(pos, quality) {
    if (disposed || !pos) return;
    const x = Number(pos.x) || 0;
    const z = Number(pos.z) || 0;
    const style = classify(quality, 'smash');
    const cfg = RIBBON_STYLES[style];
    const dustPalette = DUST_PALETTES[style];
    const burst = style === STYLE_BURST;
    // classify 使用重杀作为默认球路，普通重杀、完美/弹反、必杀分别使用三档参数。
    const impact = burst ? BURST_IMPACT : style === STYLE_SMASH ? SMASH_IMPACT : STRONG_IMPACT;
    const { scale, duration, dustCount, dustMin, dustMax } = impact;
    spawnRing(x, 0.03, z, cfg.haloOuter, 0.35, scale, duration, 0, 0.96, true,
      burst ? burstWaveGeo : shockwaveGeo);
    spawnRing(x, 0.035, z, cfg.haloInner, 0.22, scale * 0.72, duration * 0.86, 0.06, burst ? 1 : 0.84, true);

    for (let i = 0; i < dustCount; i++) {
      const a = (i / dustCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = dustMin + Math.random() * (dustMax - dustMin);
      const color = dustPalette[(Math.random() * dustPalette.length) | 0];
      emitParticle(
        x + Math.cos(a) * 0.12,
        0.05 + Math.random() * 0.06,
        z + Math.sin(a) * 0.12,
        Math.cos(a) * speed,
        0.45 + Math.random() * 2.4,
        Math.sin(a) * speed,
        color,
        0.3 + Math.random() * 0.36,
        2.9,
        6.8
      );
    }

    spawnFlashLight(x, 0.45, z, cfg.haloGlow, impact.peak, impact.flash);
  }

  // ---------------------------------------------------------------------------
  // 每帧更新：尾迹采样、丝带重建、窗口光环、冲击波/粒子/点光生命周期
  // ---------------------------------------------------------------------------
  function updateTrail(shuttle, dt) {
    const sx = Number(shuttle.pos.x) || 0;
    const sy = Number(shuttle.pos.y) || 0;
    const sz = Number(shuttle.pos.z) || 0;
    const vel = shuttle.vel;
    const velSpeed = vel
      ? Math.hypot(Number(vel.x) || 0, Number(vel.y) || 0, Number(vel.z) || 0)
      : 0;
    const speed = Math.max(Number(shuttle.speed) || 0, velSpeed);
    const style = classify(shuttle.quality, shuttle.shotType);
    const cfg = RIBBON_STYLES[style];
    const burst = style === STYLE_BURST;

    // 发球重置 / 联机瞬移检测：出现明显跳变时清空尾迹，杜绝跨场拉丝
    if (hasLastTrailPos) {
      const dx = sx - lastTrailPos.x;
      const dy = sy - lastTrailPos.y;
      const dz = sz - lastTrailPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const jumpLimit = Math.max(1.25, speed * dt * 2.6 + 0.8);
      if (distSq > jumpLimit * jumpLimit) {
        trailCount = 0;
      }
    }

    if (velSpeed > 0.5) {
      lastDir.set((Number(vel.x) || 0) / velSpeed, (Number(vel.y) || 0) / velSpeed, (Number(vel.z) || 0) / velSpeed);
      hasLastDir = true;
      lastDirTime = elapsed;
    }

    // 每帧压入当前球位，并保留最近 16~20 帧
    if (trailCount > 0) {
      const head = trailPointAt(0);
      if ((head.x - sx) ** 2 + (head.y - sy) ** 2 + (head.z - sz) ** 2 < 1e-5) {
        head.set(sx, sy, sz);
      } else {
        pushTrailPoint(sx, sy, sz);
      }
    } else {
      pushTrailPoint(sx, sy, sz);
    }
    const targetCount = Math.min(cfg.points, TRAIL_MAX_POINTS);
    while (trailCount > targetCount) {
      trailCount--;
    }

    lastTrailPos.set(sx, sy, sz);
    hasLastTrailPos = true;

    const count = trailCount;
    if (count < 2) {
      outerRibbon.geo.setDrawRange(0, 0);
      coreRibbon.geo.setDrawRange(0, 0);
      outerRibbon.mesh.visible = false;
      coreRibbon.mesh.visible = false;
      return;
    }

    getCameraPos(shuttle);
    outerRibbon.mat.opacity = cfg.outerOpacity;
    coreRibbon.mat.opacity = cfg.coreOpacity;
    const speedFactor = clamp((speed - 4) / 30, 0, 1);
    const invDt = 1 / Math.max(dt, 1 / 120);

    const oPos = outerRibbon.positions;
    const oCol = outerRibbon.colors;
    const cPos = coreRibbon.positions;
    const cCol = coreRibbon.colors;

    for (let i = 0; i < count; i++) {
      const p = trailPointAt(i);
      const pPrev = i > 0 ? trailPointAt(i - 1) : p;
      const pNext = i < count - 1 ? trailPointAt(i + 1) : p;

      tmpDir.subVectors(pPrev, pNext);
      if (tmpDir.lengthSq() < 1e-6) tmpDir.set(0, 0, -1);
      else tmpDir.normalize();

      tmpToCam.subVectors(cameraPos, p).normalize();
      tmpSide.crossVectors(tmpDir, tmpToCam);
      if (tmpSide.lengthSq() < 1e-6) tmpSide.set(1, 0, 0);
      else tmpSide.normalize();

      const t = i / (count - 1); // 0 = 最新球头，1 = 最旧末端
      prevPoint.copy(pNext);
      const segLen = i < count - 1 ? p.distanceTo(prevPoint) : 0;
      const localSpeed = clamp(segLen * invDt / 32, 0, 1);
      const sf = clamp(0.6 * speedFactor + 0.4 * localSpeed, 0, 1);
      const taper = Math.pow(1 - t, 1.2);
      const halfW = cfg.width * (0.5 + 1.05 * sf) * taper;

      let jitter = 0;
      if (cfg.jitter > 0 && i > 0 && i < count - 1) {
        jitter = Math.sin(i * 4.7 + elapsed * 48) * cfg.jitter * (1 - t * 0.4);
      }
      const cx = p.x + tmpSide.x * jitter;
      const cy = p.y + tmpSide.y * jitter;
      const cz = p.z + tmpSide.z * jitter;

      const vi = i * 2;
      const v0 = vi * 3;
      const v1 = (vi + 1) * 3;

      const ow = outerRibbon.baseWidth * halfW;
      oPos[v0] = cx + tmpSide.x * ow;
      oPos[v0 + 1] = cy + tmpSide.y * ow;
      oPos[v0 + 2] = cz + tmpSide.z * ow;
      oPos[v1] = cx - tmpSide.x * ow;
      oPos[v1 + 1] = cy - tmpSide.y * ow;
      oPos[v1 + 2] = cz - tmpSide.z * ow;

      const cw = coreRibbon.baseWidth * halfW;
      cPos[v0] = cx + tmpSide.x * cw;
      cPos[v0 + 1] = cy + tmpSide.y * cw;
      cPos[v0 + 2] = cz + tmpSide.z * cw;
      cPos[v1] = cx - tmpSide.x * cw;
      cPos[v1 + 1] = cy - tmpSide.y * cw;
      cPos[v1 + 2] = cz - tmpSide.z * cw;

      if (t < 0.45) tmpColor.copy(cfg.head).lerp(cfg.mid, t / 0.45);
      else tmpColor.copy(cfg.mid).lerp(cfg.tail, (t - 0.45) / 0.55);

      const bright = (0.55 + 0.75 * sf) * Math.pow(1 - t, burst ? 0.95 : 1.45);
      const r = tmpColor.r * bright;
      const g = tmpColor.g * bright;
      const b = tmpColor.b * bright;

      oCol[v0] = r; oCol[v0 + 1] = g; oCol[v0 + 2] = b;
      oCol[v1] = r; oCol[v1 + 1] = g; oCol[v1 + 2] = b;
      // 核心更白更亮，末端仍平滑淡出
      const cr = burst ? 1.65 * bright : (r + 0.28 * bright) * 1.1;
      const cg = burst ? cr : (g + 0.28 * bright) * 1.1;
      const cb = burst ? cr : (b + 0.28 * bright) * 1.1;
      cCol[v0] = cr; cCol[v0 + 1] = cg; cCol[v0 + 2] = cb;
      cCol[v1] = cr; cCol[v1 + 1] = cg; cCol[v1 + 2] = cb;
    }

    outerRibbon.posAttr.needsUpdate = true;
    outerRibbon.colAttr.needsUpdate = true;
    coreRibbon.posAttr.needsUpdate = true;
    coreRibbon.colAttr.needsUpdate = true;
    outerRibbon.geo.setDrawRange(0, (count - 1) * 6);
    coreRibbon.geo.setDrawRange(0, (count - 1) * 6);
    outerRibbon.mesh.visible = true;
    coreRibbon.mesh.visible = true;
  }

  function updateHalo(shuttle, hitWindow) {
    const perfect = Boolean(hitWindow && hitWindow.isPerfectWindow);
    const parry = Boolean(hitWindow && hitWindow.isParryWindow);
    if (!perfect && !parry) {
      haloGroup.visible = false;
      return;
    }
    const style = parry ? STYLE_PARRY : STYLE_PERFECT;
    const cfg = RIBBON_STYLES[style];
    const sx = Number(shuttle.pos.x) || 0;
    const sy = Number(shuttle.pos.y) || 0;
    const sz = Number(shuttle.pos.z) || 0;

    getCameraPos(hitWindow);
    haloGroup.visible = true;
    haloGroup.position.set(sx, sy, sz);
    haloFace.lookAt(cameraPos);
    haloGlow.quaternion.copy(haloFace.quaternion);

    const freq = parry ? 24 : 17;
    const pulse = 1 + Math.sin(elapsed * freq) * (parry ? 0.18 : 0.14);
    const spin = elapsed * (parry ? 5.5 : -3.2);
    haloHoriz.rotation.z = spin;
    haloHoriz.scale.setScalar(pulse);
    haloFace.scale.setScalar(1.03 + (pulse - 1) * 0.8);
    haloGlow.scale.setScalar(0.9 + Math.sin(elapsed * freq + 0.6) * 0.12);

    haloHorizMat.color.setHex(cfg.haloOuter);
    haloFaceMat.color.setHex(cfg.haloInner);
    haloGlowMat.color.setHex(cfg.haloGlow);
    haloHorizMat.opacity = 0.72 + 0.26 * (pulse - 0.82);
    haloFaceMat.opacity = parry ? 0.88 : 0.8;
    haloGlowMat.opacity = 0.42 + 0.14 * Math.sin(elapsed * freq);
  }

  function updateEffects(dt) {
    getCameraPos();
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
      sw.mesh.scale.setScalar(sw.startScale + (sw.endScale - sw.startScale) * easeOut);
      if (!sw.horizontal) {
        updateBillboardQuat(sw.mesh.position.x, sw.mesh.position.y, sw.mesh.position.z);
        sw.mesh.quaternion.copy(billboardQuat);
      }
      sw.mat.opacity = sw.baseOpacity * (1 - t) * (1 - t);
    }

    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const slot = lights[i];
      if (!slot.active) continue;
      slot.age += dt;
      const t = slot.age / slot.duration;
      if (t >= 1) {
        slot.active = false;
        slot.light.visible = false;
        slot.light.intensity = 0;
        continue;
      }
      slot.light.intensity = slot.peak * (1 - t) * (1 - t);
    }

    let anyActive = false;
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) continue;
      dirty = true;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        particlePositions[i * 3 + 1] = -100;
        particleColors[i * 3] = 0;
        particleColors[i * 3 + 1] = 0;
        particleColors[i * 3 + 2] = 0;
        continue;
      }
      anyActive = true;
      const damp = Math.exp(-dt * p.drag);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.025, p.y + p.vy * dt);
      p.z += p.vz * dt;

      const fade = Math.pow(1 - p.age / p.maxAge, 1.4);
      particlePositions[i * 3] = p.x;
      particlePositions[i * 3 + 1] = p.y;
      particlePositions[i * 3 + 2] = p.z;
      particleColors[i * 3] = p.r * fade;
      particleColors[i * 3 + 1] = p.g * fade;
      particleColors[i * 3 + 2] = p.b * fade;
    }
    if (dirty) {
      particlePosAttr.needsUpdate = true;
      particleColAttr.needsUpdate = true;
    }
    particlePoints.visible = anyActive;
  }

  function update(dt, shuttle, hitWindow) {
    if (disposed) return;
    const rawDt = Number(dt);
    const safeDt = clamp(Number.isFinite(rawDt) ? rawDt : 1 / 60, 0, 0.05);
    elapsed += safeDt;

    if (!shuttle || !shuttle.pos || !shuttle.inFlight) {
      resetTrail();
      updateEffects(safeDt);
      return;
    }
    updateTrail(shuttle, safeDt);
    updateHalo(shuttle, hitWindow);
    updateEffects(safeDt);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    resetTrail();
    for (let i = 0; i < ownedObjects.length; i++) {
      const obj = ownedObjects[i];
      if (scene && obj.parent === scene) scene.remove(obj);
      else if (obj.parent) obj.parent.remove(obj);
    }
    for (let i = 0; i < geometries.length; i++) geometries[i].dispose();
    for (let i = 0; i < materials.length; i++) materials[i].dispose();
    for (let i = 0; i < textures.length; i++) textures[i].dispose();
    ownedObjects.length = 0;
    geometries.length = 0;
    materials.length = 0;
    textures.length = 0;
  }

  return {
    update,
    spawnHitBurst,
    spawnShockwave,
    resetTrail,
    dispose,
  };
}
