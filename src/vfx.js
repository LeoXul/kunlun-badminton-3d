// 《羽刃：极速对决》v1.6 BWF 写实转播级 3D 击球特效与尾迹系统
// 纯 Three.js 程序化生成，零外网资源；所有几何体、材质、纹理与粒子在初始化时
// 一次性预分配，update / spawn 路径不创建新对象，不触发 GC。
// 视觉基调：空气动力学流光尾迹 + 广播级细环 HUD + 细腻速度线/空气微粒，
// 不使用卡通色块、霓虹描边或遮挡地胶纹理的实心光斑。

const TRAIL_MAX_POINTS = 22;
const MAX_PARTICLES = 220;
const MAX_STREAKS = 96;
const SHOCKWAVE_POOL_SIZE = 12;
const LIGHT_POOL_SIZE = 2;

const STYLE_NORMAL = 0;
const STYLE_SMASH = 1;
const STYLE_PERFECT = 2;
const STYLE_PARRY = 3;
const STYLE_BURST = 4;

const STRONG_SPARKS = { motes: 18, lines: 10, speedMin: 2.2, speedMax: 6.2, spread: 0.38 };
const HIT_SPARKS = {
  [STYLE_NORMAL]: { motes: 7, lines: 4, speedMin: 1.0, speedMax: 2.8, spread: 0.24 },
  [STYLE_SMASH]: { motes: 13, lines: 8, speedMin: 1.8, speedMax: 5.0, spread: 0.32 },
  [STYLE_PERFECT]: STRONG_SPARKS,
  [STYLE_PARRY]: STRONG_SPARKS,
  [STYLE_BURST]: { motes: 30, lines: 18, speedMin: 3.2, speedMax: 9.5, spread: 0.46 },
};

const SMASH_IMPACT = {
  scale: 3.2, duration: 0.36, dustCount: 18, streakCount: 10,
  dustMin: 1.0, dustMax: 3.4, peak: 2.2, flash: 0.14,
};
const STRONG_IMPACT = {
  scale: 4.0, duration: 0.44, dustCount: 26, streakCount: 14,
  dustMin: 1.2, dustMax: 4.2, peak: 3.6, flash: 0.16,
};
const BURST_IMPACT = {
  scale: 6.4, duration: 0.54, dustCount: 40, streakCount: 22,
  dustMin: 2.2, dustMax: 6.5, peak: 6.5, flash: 0.2,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// 柔和径向微粒贴图：中心紧凑、外沿轻雾，模拟摄影景深下的空气微尘。
function createMoteTexture(THREE) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 0.5, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.96)');
  grad.addColorStop(0.22, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.58, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  if (THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// 尾迹横截面羽化贴图：高斯亮芯 + 柔和气流外缘，消除硬边色块。
function createStreamTexture(THREE) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  for (let y = 0; y < 64; y++) {
    const d = ((y + 0.5) / 64 - 0.5) * 2;
    const core = Math.exp(-d * d * 14);
    const veil = Math.exp(-d * d * 3.2);
    const edge = Math.max(0, 1 - d * d);
    const a = clamp((0.62 * core + 0.38 * veil) * edge, 0, 1);
    ctx.fillStyle = `rgba(255,255,255,${a.toFixed(4)})`;
    ctx.fillRect(0, y, 4, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

// 广播级几何光环：锐利同心细环 + 极轻微的径向衰减，不遮挡真实地胶纹理。
function createRingTexture(THREE, kind) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = size / 2;

  const wash = ctx.createRadialGradient(c, c, size * 0.06, c, c, size * 0.48);
  wash.addColorStop(0, 'rgba(255,255,255,0)');
  wash.addColorStop(0.58, 'rgba(255,255,255,0.018)');
  wash.addColorStop(0.86, 'rgba(255,255,255,0.06)');
  wash.addColorStop(0.94, 'rgba(255,255,255,0.025)');
  wash.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, size, size);

  function hairline(radius, width, alpha) {
    ctx.beginPath();
    ctx.arc(c, c, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  if (kind === 'prompt') {
    hairline(size * 0.445, 1.6, 0.92);
    hairline(size * 0.425, 0.7, 0.26);
    hairline(size * 0.30, 1.0, 0.46);
    hairline(size * 0.285, 0.6, 0.16);
    ctx.strokeStyle = 'rgba(255,255,255,0.58)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * size * 0.464, c + Math.sin(a) * size * 0.464);
      ctx.lineTo(c + Math.cos(a) * size * 0.49, c + Math.sin(a) * size * 0.49);
      ctx.stroke();
    }
  } else if (kind === 'impact') {
    hairline(size * 0.455, 2.0, 0.9);
    hairline(size * 0.435, 0.8, 0.24);
    hairline(size * 0.355, 1.0, 0.42);
    hairline(size * 0.335, 0.6, 0.14);
  } else if (kind === 'hit') {
    hairline(size * 0.45, 1.5, 0.86);
    hairline(size * 0.375, 0.9, 0.34);
  } else {
    hairline(size * 0.46, 1.3, 0.95);
    hairline(size * 0.44, 0.7, 0.22);
  }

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
  // 写实配色表（银白柔和流线 / 炽白与金红高能气痕），全部预分配为 THREE.Color
  // ---------------------------------------------------------------------------
  const RIBBON_STYLES = [
    {
      head: new THREE.Color(0xffffff),
      mid: new THREE.Color(0xe6eef6),
      tail: new THREE.Color(0xb2c4d6),
      hot: new THREE.Color(0xdce8f4),
      width: 0.52,
      outerAlpha: 0.22,
      coreAlpha: 0.38,
      points: 14,
      haloOuter: 0xdce8f4,
      haloInner: 0xf4f8fc,
      haloGlow: 0xdce8f4,
    },
    {
      head: new THREE.Color(0xffffff),
      mid: new THREE.Color(0xffe2b8),
      tail: new THREE.Color(0xd07a42),
      hot: new THREE.Color(0xffa65e),
      width: 0.92,
      outerAlpha: 0.36,
      coreAlpha: 0.58,
      points: 18,
      haloOuter: 0xe6b477,
      haloInner: 0xfff4e0,
      haloGlow: 0xffd6a0,
    },
    {
      head: new THREE.Color(0xffffff),
      mid: new THREE.Color(0xffe8c4),
      tail: new THREE.Color(0xd98a4a),
      hot: new THREE.Color(0xffb064),
      width: 1.02,
      outerAlpha: 0.40,
      coreAlpha: 0.64,
      points: 19,
      haloOuter: 0xf0c98e,
      haloInner: 0xfff6e6,
      haloGlow: 0xffe0b2,
    },
    {
      head: new THREE.Color(0xffffff),
      mid: new THREE.Color(0xdceaf5),
      tail: new THREE.Color(0x9db4c8),
      hot: new THREE.Color(0xcfe3f2),
      width: 0.96,
      outerAlpha: 0.36,
      coreAlpha: 0.58,
      points: 19,
      haloOuter: 0xbcd6e8,
      haloInner: 0xf2f8fc,
      haloGlow: 0xd8eaf6,
    },
    {
      head: new THREE.Color(0xffffff),
      mid: new THREE.Color(0xffd6a0),
      tail: new THREE.Color(0xc24e28),
      hot: new THREE.Color(0xff7a3c),
      width: 1.05,
      outerAlpha: 0.44,
      coreAlpha: 0.72,
      points: TRAIL_MAX_POINTS,
      haloOuter: 0xe59a5e,
      haloInner: 0xfff0d6,
      haloGlow: 0xffc287,
    },
  ];

  const BURST_PALETTES = [
    [new THREE.Color(0xffffff), new THREE.Color(0xe8f0f8), new THREE.Color(0xc9d8e6), new THREE.Color(0xa8bccf)],
    [new THREE.Color(0xffffff), new THREE.Color(0xfff2dc), new THREE.Color(0xf2c48c), new THREE.Color(0xd08a52)],
    [new THREE.Color(0xffffff), new THREE.Color(0xfff3d8), new THREE.Color(0xf5c882), new THREE.Color(0xd98d4a)],
    [new THREE.Color(0xffffff), new THREE.Color(0xe6f2fa), new THREE.Color(0xc6dcec), new THREE.Color(0x9eb8cc)],
    [new THREE.Color(0xffffff), new THREE.Color(0xfff0d2), new THREE.Color(0xffc27a), new THREE.Color(0xd85c32)],
  ];

  const DUST_PALETTES = [
    [new THREE.Color(0xffffff), new THREE.Color(0xdfe9f2), new THREE.Color(0xb9ccd9)],
    [new THREE.Color(0xfff7e8), new THREE.Color(0xead0aa), new THREE.Color(0xc8b392)],
    [new THREE.Color(0xfff5e0), new THREE.Color(0xedd0a0), new THREE.Color(0xd0a77e)],
    [new THREE.Color(0xf2f8fc), new THREE.Color(0xd6e6f2), new THREE.Color(0xb2c9d8)],
    [new THREE.Color(0xfff2d8), new THREE.Color(0xf0be84), new THREE.Color(0xd4784c)],
  ];

  const moteTexture = createMoteTexture(THREE);
  const streamTexture = createStreamTexture(THREE);
  const ringTextures = {
    prompt: createRingTexture(THREE, 'prompt'),
    impact: createRingTexture(THREE, 'impact'),
    hit: createRingTexture(THREE, 'hit'),
    wave: createRingTexture(THREE, 'wave'),
  };
  if (moteTexture) textures.push(moteTexture);
  if (streamTexture) textures.push(streamTexture);
  for (const key in ringTextures) {
    if (ringTextures[key]) textures.push(ringTextures[key]);
  }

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
  // 1. 双层空气动力学流光尾迹（羽化外层气流 + 细亮芯线，逐顶点 RGBA 淡出）
  // ---------------------------------------------------------------------------
  function createRibbon(baseWidth, renderOrder) {
    const vertexCount = TRAIL_MAX_POINTS * 2;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 4);
    const uvs = new Float32Array(vertexCount * 2);
    const indices = [];
    for (let i = 0; i < TRAIL_MAX_POINTS - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    for (let i = 0; i < TRAIL_MAX_POINTS; i++) {
      const u = i / (TRAIL_MAX_POINTS - 1);
      const k = i * 4;
      uvs[k] = u;
      uvs[k + 1] = 0;
      uvs[k + 2] = u;
      uvs[k + 3] = 1;
    }

    const geo = ownGeo(new THREE.BufferGeometry());
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 4);
    const uvAttr = new THREE.BufferAttribute(uvs, 2);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('color', colAttr);
    geo.setAttribute('uv', uvAttr);
    geo.setIndex(indices);
    geo.setDrawRange(0, 0);

    const mat = ownMat(new THREE.MeshBasicMaterial({
      map: streamTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.4,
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

  const outerRibbon = createRibbon(0.07, 5);
  const coreRibbon = createRibbon(0.026, 6);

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
  const tmpCoreColor = new THREE.Color();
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
  // 2. 击球提示窗口：广播级同心细环（水平测距环 + 面向相机细环）
  // ---------------------------------------------------------------------------
  const haloGroup = track(new THREE.Group());
  haloGroup.visible = false;
  haloGroup.renderOrder = 7;

  const ringPlaneGeo = ownGeo(new THREE.PlaneGeometry(1, 1));

  const haloHorizMat = ownMat(new THREE.MeshBasicMaterial({
    map: ringTextures.prompt,
    color: 0xf0c98e,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const haloHoriz = new THREE.Mesh(ringPlaneGeo, haloHorizMat);
  haloHoriz.rotation.x = -Math.PI / 2;
  haloHoriz.scale.setScalar(1.45);
  haloHoriz.renderOrder = 7;
  haloGroup.add(haloHoriz);

  const haloFaceMat = ownMat(new THREE.MeshBasicMaterial({
    map: ringTextures.hit,
    color: 0xfff6e6,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const haloFace = new THREE.Mesh(ringPlaneGeo, haloFaceMat);
  haloFace.scale.setScalar(1.05);
  haloFace.renderOrder = 7;
  haloGroup.add(haloFace);

  // ---------------------------------------------------------------------------
  // 3/4. 预分配微粒池 + 速度线池（击球气流与落地微尘共用，零运行期分配）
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
    size: 0.075,
    map: moteTexture,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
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
      age: 0, maxAge: 0.3,
      r: 1, g: 1, b: 1,
      drag: 4.2,
      gravity: 2.4,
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

  // 轻盈速度线：1px 细线段沿速度方向拖出运动模糊，尾端 alpha 归零
  const streakPositions = new Float32Array(MAX_STREAKS * 6);
  const streakColors = new Float32Array(MAX_STREAKS * 8);
  for (let i = 0; i < MAX_STREAKS; i++) streakPositions[i * 6 + 1] = -100;

  const streakGeo = ownGeo(new THREE.BufferGeometry());
  const streakPosAttr = new THREE.BufferAttribute(streakPositions, 3);
  const streakColAttr = new THREE.BufferAttribute(streakColors, 4);
  streakPosAttr.setUsage(THREE.DynamicDrawUsage);
  streakColAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', streakPosAttr);
  streakGeo.setAttribute('color', streakColAttr);

  const streakMat = ownMat(new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const streakLines = track(new THREE.LineSegments(streakGeo, streakMat));
  streakLines.frustumCulled = false;
  streakLines.visible = false;
  streakLines.renderOrder = 8;

  const streaks = [];
  for (let i = 0; i < MAX_STREAKS; i++) {
    streaks.push({
      active: false,
      x: 0, y: -100, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, maxAge: 0.18,
      r: 1, g: 1, b: 1,
      drag: 3.2,
      gravity: 1.6,
      lengthFactor: 0.02,
    });
  }
  let streakCursor = 0;

  function emitStreak(x, y, z, vx, vy, vz, color, maxAge, drag, gravity, lengthFactor) {
    const s = streaks[streakCursor];
    streakCursor = (streakCursor + 1) % MAX_STREAKS;
    s.active = true;
    s.x = x; s.y = y; s.z = z;
    s.vx = vx; s.vy = vy; s.vz = vz;
    s.age = 0;
    s.maxAge = maxAge;
    s.r = color.r; s.g = color.g; s.b = color.b;
    s.drag = drag;
    s.gravity = gravity;
    s.lengthFactor = lengthFactor;
  }

  // ---------------------------------------------------------------------------
  // 冲击波池（地面同心细环 + 击球点面向相机的细环，共享几何、按类型切贴图）
  // ---------------------------------------------------------------------------
  const shockwaves = [];
  for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
    const mat = ownMat(new THREE.MeshBasicMaterial({
      map: ringTextures.impact,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const mesh = track(new THREE.Mesh(ringPlaneGeo, mat));
    mesh.visible = false;
    mesh.renderOrder = 6;
    shockwaves.push({
      mesh,
      mat,
      active: false,
      age: 0,
      delay: 0,
      duration: 0.34,
      startScale: 0.3,
      endScale: 3.2,
      baseOpacity: 0.6,
      horizontal: true,
    });
  }

  function acquireShockwave() {
    for (let i = 0; i < SHOCKWAVE_POOL_SIZE; i++) {
      if (!shockwaves[i].active) return shockwaves[i];
    }
    return shockwaves[0];
  }

  function spawnRing(x, y, z, colorHex, startScale, endScale, duration, delay, opacity, horizontal, kind) {
    const sw = acquireShockwave();
    sw.active = true;
    sw.age = -delay;
    sw.delay = delay;
    sw.duration = duration;
    sw.startScale = startScale;
    sw.endScale = endScale;
    sw.baseOpacity = opacity;
    sw.horizontal = horizontal;
    sw.mat.map = ringTextures[kind] || ringTextures.impact;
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
  // 短暂点光闪耀池（克制的曝光反馈，不破坏场馆真实光照）
  // ---------------------------------------------------------------------------
  const lights = [];
  for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
    const light = new THREE.PointLight(0xffffff, 0, 4.5, 2);
    light.visible = false;
    track(light);
    lights.push({ light, active: false, age: 0, duration: 0.14, peak: 0 });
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
  // 击球气流：沿出球方向的窄锥速度线 + 空气扩散微粒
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
    const { motes, lines, speedMin, speedMax, spread } = HIT_SPARKS[style];

    for (let i = 0; i < motes; i++) {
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
        x + (Math.random() - 0.5) * 0.05,
        y + (Math.random() - 0.5) * 0.05,
        z + (Math.random() - 0.5) * 0.05,
        tmpVel.x, tmpVel.y, tmpVel.z,
        color,
        0.16 + Math.random() * 0.22,
        5.0,
        2.4
      );
    }

    for (let i = 0; i < lines; i++) {
      const speed = (speedMin + Math.random() * (speedMax - speedMin)) * 1.25;
      const r = Math.sqrt(Math.random()) * spread * 0.75;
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
      emitStreak(
        x + (Math.random() - 0.5) * 0.04,
        y + (Math.random() - 0.5) * 0.04,
        z + (Math.random() - 0.5) * 0.04,
        tmpVel.x, tmpVel.y, tmpVel.z,
        color,
        0.10 + Math.random() * 0.14,
        3.2,
        1.6,
        0.018 + Math.random() * 0.014
      );
    }

    // 必杀的极细气浪先冲出，在内层亮环消失前扫过外围。
    if (burst) {
      spawnRing(x, y, z, cfg.haloOuter, 0.35, 4.6, 0.22, 0, 0.62, false, 'wave');
    }
    spawnRing(
      x, y, z,
      cfg.haloInner,
      strong ? 0.28 : 0.18,
      strong ? 1.7 : 0.95,
      strong ? 0.24 : 0.17,
      0,
      strong ? 0.55 : 0.32,
      false,
      'hit'
    );
    if (strong) {
      spawnFlashLight(x, y, z, cfg.haloGlow, burst ? 5 : 2.2, 0.14);
    }
  }

  // ---------------------------------------------------------------------------
  // 重杀落地冲击波：双层地面同心细环 + 贴地空气微粒与速度线 + 克制闪光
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
    const { scale, duration, dustCount, streakCount, dustMin, dustMax } = impact;
    spawnRing(x, 0.022, z, cfg.haloOuter, 0.28, scale, duration, 0,
      burst ? 0.72 : 0.56, true, 'impact');
    spawnRing(x, 0.026, z, cfg.haloInner, 0.2, scale * 0.72, duration * 0.88, 0.05,
      burst ? 0.5 : 0.36, true, 'hit');

    for (let i = 0; i < dustCount; i++) {
      const a = (i / dustCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = dustMin + Math.random() * (dustMax - dustMin);
      const color = dustPalette[(Math.random() * dustPalette.length) | 0];
      emitParticle(
        x + Math.cos(a) * 0.1,
        0.04 + Math.random() * 0.04,
        z + Math.sin(a) * 0.1,
        Math.cos(a) * speed,
        0.22 + Math.random() * 1.05,
        Math.sin(a) * speed,
        color,
        0.22 + Math.random() * 0.28,
        4.2,
        3.0
      );
    }

    for (let i = 0; i < streakCount; i++) {
      const a = (i / streakCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = (dustMin + Math.random() * (dustMax - dustMin)) * 1.3;
      const color = dustPalette[(Math.random() * dustPalette.length) | 0];
      emitStreak(
        x + Math.cos(a) * 0.08,
        0.04 + Math.random() * 0.04,
        z + Math.sin(a) * 0.08,
        Math.cos(a) * speed,
        0.12 + Math.random() * 0.3,
        Math.sin(a) * speed,
        color,
        0.12 + Math.random() * 0.16,
        4.0,
        2.0,
        0.012 + Math.random() * 0.01
      );
    }

    spawnFlashLight(x, 0.35, z, cfg.haloGlow, impact.peak, impact.flash);
  }

  // ---------------------------------------------------------------------------
  // 每帧更新：尾迹采样、丝带重建、窗口光环、冲击波/粒子/速度线/点光生命周期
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
    const speedFactor = clamp((speed - 4.5) / 26, 0, 1);
    const hot = style === STYLE_SMASH || style === STYLE_PERFECT || style === STYLE_BURST;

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

    // 每帧压入当前球位，按球速保留 8~22 帧的流线长度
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
    const targetCount = clamp(
      Math.round(cfg.points * (0.55 + 0.45 * speedFactor)),
      5,
      TRAIL_MAX_POINTS
    );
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
    outerRibbon.mat.opacity = cfg.outerAlpha;
    coreRibbon.mat.opacity = cfg.coreAlpha;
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
      const localSpeed = clamp(segLen * invDt / 28, 0, 1);
      const sf = clamp(0.65 * speedFactor + 0.35 * localSpeed, 0, 1);
      // 空气动力学收束：前段柔和、后段细长渐隐；高速时横向轻微扩张
      const taper = Math.pow(1 - t, 1.15);
      const halfW = cfg.width * (0.34 + 0.95 * sf) * taper;
      const headFade = clamp(t / 0.07, 0.28, 1);
      const alpha = headFade * Math.pow(1 - t, 1.65) * (0.35 + 0.65 * sf);

      const vi = i * 2;
      const v0 = vi * 3;
      const v1 = (vi + 1) * 3;

      const ow = outerRibbon.baseWidth * halfW;
      oPos[v0] = p.x + tmpSide.x * ow;
      oPos[v0 + 1] = p.y + tmpSide.y * ow;
      oPos[v0 + 2] = p.z + tmpSide.z * ow;
      oPos[v1] = p.x - tmpSide.x * ow;
      oPos[v1 + 1] = p.y - tmpSide.y * ow;
      oPos[v1 + 2] = p.z - tmpSide.z * ow;

      const cw = coreRibbon.baseWidth * halfW;
      cPos[v0] = p.x + tmpSide.x * cw;
      cPos[v0 + 1] = p.y + tmpSide.y * cw;
      cPos[v0 + 2] = p.z + tmpSide.z * cw;
      cPos[v1] = p.x - tmpSide.x * cw;
      cPos[v1 + 1] = p.y - tmpSide.y * cw;
      cPos[v1 + 2] = p.z - tmpSide.z * cw;

      if (t < 0.45) tmpColor.copy(cfg.head).lerp(cfg.mid, t / 0.45);
      else tmpColor.copy(cfg.mid).lerp(cfg.tail, (t - 0.45) / 0.55);
      if (hot) tmpColor.lerp(cfg.hot, sf * 0.35 * t);

      tmpCoreColor.copy(cfg.head).lerp(cfg.mid, t * (hot ? 0.55 : 0.32));

      const o4 = vi * 4;
      const o5 = (vi + 1) * 4;
      oCol[o4] = tmpColor.r;
      oCol[o4 + 1] = tmpColor.g;
      oCol[o4 + 2] = tmpColor.b;
      oCol[o4 + 3] = alpha;
      oCol[o5] = tmpColor.r;
      oCol[o5 + 1] = tmpColor.g;
      oCol[o5 + 2] = tmpColor.b;
      oCol[o5 + 3] = alpha;
      cCol[o4] = tmpCoreColor.r;
      cCol[o4 + 1] = tmpCoreColor.g;
      cCol[o4 + 2] = tmpCoreColor.b;
      cCol[o4 + 3] = alpha * 0.92;
      cCol[o5] = tmpCoreColor.r;
      cCol[o5 + 1] = tmpCoreColor.g;
      cCol[o5 + 2] = tmpCoreColor.b;
      cCol[o5 + 3] = alpha * 0.92;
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

    const freq = parry ? 11 : 9;
    const pulse = 1 + Math.sin(elapsed * freq) * (parry ? 0.06 : 0.05);
    haloHoriz.rotation.z = elapsed * (parry ? 1.1 : -0.8);
    haloHoriz.scale.setScalar(1.45 * pulse);
    haloFace.scale.setScalar(1.05 * (1 + (pulse - 1) * 0.7));

    haloHorizMat.color.setHex(cfg.haloOuter);
    haloFaceMat.color.setHex(cfg.haloInner);
    haloHorizMat.opacity = 0.48 + 0.1 * Math.sin(elapsed * freq);
    haloFaceMat.opacity = parry ? 0.5 : 0.44;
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

      const fade = Math.pow(1 - p.age / p.maxAge, 1.5);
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

    let anyStreak = false;
    let streakDirty = false;
    for (let i = 0; i < MAX_STREAKS; i++) {
      const s = streaks[i];
      if (!s.active) continue;
      streakDirty = true;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        const k = i * 6;
        streakPositions[k] = 0;
        streakPositions[k + 1] = -100;
        streakPositions[k + 2] = 0;
        streakPositions[k + 3] = 0;
        streakPositions[k + 4] = -100;
        streakPositions[k + 5] = 0;
        const c = i * 8;
        for (let j = 0; j < 8; j++) streakColors[c + j] = 0;
        continue;
      }
      anyStreak = true;
      const damp = Math.exp(-dt * s.drag);
      s.vx *= damp;
      s.vz *= damp;
      s.vy = s.vy * damp - s.gravity * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.025, s.y + s.vy * dt);
      s.z += s.vz * dt;

      const sp = Math.hypot(s.vx, s.vy, s.vz) || 1;
      const len = Math.min(0.36, sp * s.lengthFactor);
      const back = len / sp;
      const fade = Math.pow(1 - s.age / s.maxAge, 1.5);
      const k = i * 6;
      streakPositions[k] = s.x;
      streakPositions[k + 1] = s.y;
      streakPositions[k + 2] = s.z;
      streakPositions[k + 3] = s.x - s.vx * back;
      streakPositions[k + 4] = Math.max(0.025, s.y - s.vy * back);
      streakPositions[k + 5] = s.z - s.vz * back;

      const c = i * 8;
      streakColors[c] = s.r * fade;
      streakColors[c + 1] = s.g * fade;
      streakColors[c + 2] = s.b * fade;
      streakColors[c + 3] = fade;
      streakColors[c + 4] = s.r * fade;
      streakColors[c + 5] = s.g * fade;
      streakColors[c + 6] = s.b * fade;
      streakColors[c + 7] = 0;
    }
    if (streakDirty) {
      streakPosAttr.needsUpdate = true;
      streakColAttr.needsUpdate = true;
    }
    streakLines.visible = anyStreak;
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
