const PI = Math.PI;
const TAU = PI * 2;
const clamp = x => Math.max(0, Math.min(1, x));
const mix = (a, b, t) => a + (b - a) * t;
function smooth(a, b, t) {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
}

function texture(T, w, h, paint) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  paint(ctx);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// The shirt seam runs down the front. The back number spans the centre of the UVs.
function shirtTexture(T, primary, accent, shorts, number) {
  return texture(T, 512, 256, ctx => {
    const base = primary.getStyle();
    const ink = accent.getStyle();
    const dark = primary.clone().lerp(shorts, 0.65).getStyle();
    const gradient = ctx.createLinearGradient(0, 15, 0, 256);
    gradient.addColorStop(0, base);
    gradient.addColorStop(0.55, base);
    gradient.addColorStop(1, dark);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 512, 256);
    for (const flip of [1, -1]) {
      ctx.save();
      if (flip < 0) { ctx.translate(512, 0); ctx.scale(-1, 1); }
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.moveTo(85, 0);
      ctx.lineTo(177, 0);
      ctx.lineTo(140, 190);
      ctx.lineTo(115, 256);
      ctx.lineTo(72, 256);
      ctx.lineTo(109, 112);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.moveTo(162, 0);
      ctx.lineTo(180, 0);
      ctx.lineTo(145, 178);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(0, 119);
      ctx.lineTo(105, 49);
      ctx.moveTo(256, 60);
      ctx.lineTo(165, 33);
      ctx.stroke();
      ctx.fillRect(0, 226, 256, 5);
      ctx.restore();
    }
    ctx.font = '900 138px sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 8;
    ctx.strokeStyle = dark;
    ctx.strokeText(number, 256, 187, 100);
    ctx.fillStyle = ink;
    ctx.fillText(number, 256, 187, 100);
  });
}

// Elliptical cross sections [height, half width, half depth, optional z offset].
function contour(T, rows, segments = 16) {
  const positions = [], uv = [], index = [];
  const bottom = rows[0][0], height = rows[rows.length - 1][0] - bottom;
  rows.forEach(([y, rx, rz, z = 0], row) => {
    for (let i = 0; i <= segments; i++) {
      const u = i / segments, angle = (u - 0.5) * TAU;
      positions.push(rx * Math.sin(angle), y, z + rz * Math.cos(angle));
      uv.push(u, (y - bottom) / height);
      if (i && row) {
        const k = row * (segments + 1) + i, j = k - segments - 1;
        index.push(j - 1, j, k, j - 1, k, k - 1);
      }
    }
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // Average the two copies of each seam normal.
  const n = geo.attributes.normal;
  const a = new T.Vector3(), b = new T.Vector3();
  for (let i = 0; i < n.count; i += segments + 1) {
    a.fromBufferAttribute(n, i).add(b.fromBufferAttribute(n, i + segments)).normalize();
    n.setXYZ(i, a.x, a.y, a.z);
    n.setXYZ(i + segments, a.x, a.y, a.z);
  }
  return geo;
}

function makeGround(T, group, primary) {
  const map = texture(T, 128, 128, ctx => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, '#071421');
    g.addColorStop(0.52, 'rgba(4,12,22,.55)');
    g.addColorStop(1, 'rgba(4,12,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  function flat(name, geometry, color, y, alphaMap = null) {
    const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({
      color, map: alphaMap, transparent: true, depthWrite: false,
    }));
    mesh.name = name;
    mesh.rotation.x = -PI / 2;
    mesh.position.y = y;
    group.add(mesh);
    return mesh;
  }
  const circle = new T.CircleGeometry(1, 40);
  const shadow = flat('ContactShadow', circle, map ? 0xffffff : 0x081322, 0.008, map);
  const contacts = [-1, 1].map(() => flat('FootShadow', circle, 0x091322, 0.009, map));
  const track = flat('StaminaTrack', new T.RingGeometry(0.505, 0.52, 96), 0xbdd7df, 0.011);
  track.material.opacity = 0.13;
  const ring = flat('Stamina', new T.RingGeometry(0.502, 0.523, 96, 1, PI / 2), primary, 0.012);
  ring.renderOrder = 1;
  const low = new T.Color(0xff5449), mid = new T.Color(0xffca48);
  const full = primary.clone().lerp(new T.Color(0xc5fff7), 0.33);
  return (stamina, airborne, pelvis, legs) => {
    const s = clamp(stamina);
    ring.geometry.setDrawRange(0, Math.round(s * 96) * 6);
    ring.material.color.copy(low).lerp(mid, smooth(0.1, 0.45, s)).lerp(full, smooth(0.45, 0.8, s));
    ring.material.opacity = 0.29 + (1 - s) * 0.48;
    const scale = 1 - 0.33 * airborne;
    shadow.scale.set(0.62 * scale, 0.41 * scale, 1);
    shadow.position.x = pelvis.position.x * 0.65;
    shadow.position.z = pelvis.position.z * 0.65;
    shadow.material.opacity = (map ? 0.62 : 0.21) * (1 - 0.72 * airborne);
    for (let i = 0; i < 2; i++) {
      const foot = legs[i].target, contact = contacts[i];
      contact.position.x = foot.x;
      contact.position.z = foot.z - 0.055;
      contact.scale.set(0.135, 0.22, 1);
      contact.material.opacity = (map ? 0.8 : 0.3) * (1 - smooth(0.1, 0.29, foot.y));
    }
  };
}

// Store recent racket sweeps in court coordinates so running doesn't drag old light along.
function makeTrail(T, group, racket) {
  const capacity = 24, lifetime = 0.155;
  // Two strips share a draw call. The one across the strings remains visible
  // when the overhead swing plane is almost edge-on to the court camera.
  const radii = [0.27, 0.53, 0.63, 0.665, 0.72];
  const alpha = [0, 0.3, 0.55, 1, 0];
  const offsets = [-0.145, -0.072, 0, 0.072, 0.145];
  const glow = [0, 0.42, 0.64, 0.42, 0];
  const width = radii.length + offsets.length;
  const geo = new T.BufferGeometry();
  const positions = new T.BufferAttribute(new Float32Array(capacity * width * 3), 3);
  const colors = new T.BufferAttribute(new Float32Array(capacity * width * 4), 4);
  geo.setAttribute('position', positions.setUsage(T.DynamicDrawUsage));
  geo.setAttribute('color', colors.setUsage(T.DynamicDrawUsage));
  const index = [];
  for (let row = 1; row < capacity; row++) {
    for (let col = 1; col < width; col++) {
      if (col === radii.length) continue;
      const k = row * width + col;
      index.push(k - width - 1, k - width, k, k - width - 1, k, k - 1);
    }
  }
  geo.setIndex(index);
  const mat = new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide,
    blending: T.AdditiveBlending, toneMapped: false,
  });
  mat.forceSinglePass = true;
  const trail = new T.Mesh(geo, mat);
  trail.name = 'SwingTrail';
  trail.visible = false;
  trail.frustumCulled = false;
  trail.renderOrder = 3;
  group.add(trail);
  const history = Array.from({ length: capacity }, () => ({
    base: new T.Vector3(), axis: new T.Vector3(), across: new T.Vector3(), time: 0, strength: 0,
  }));
  const inner = new T.Color(), edge = new T.Color(), color = new T.Color();
  const inverse = new T.Matrix4();
  const point = new T.Vector3();
  let count = 0, head = 0;

  function reset(quality, dive, smash) {
    count = 0;
    trail.visible = false;
    if (dive) { inner.setHex(0x9751ff); edge.setHex(0x53ffff); }
    else if (quality === 'perfect') { inner.setHex(0xff9e0e); edge.setHex(0xffec69); }
    else if (smash) { inner.setHex(0xff4907); edge.setHex(0xffb631); }
    else { inner.setHex(0x72baff); edge.setHex(0xe2f8ff); }
  }

  function sample(time, strength) {
    while (count && time - history[(head + capacity - count + 1) % capacity].time >= lifetime) count--;
    if (strength > 0) {
      racket.updateWorldMatrix(true, false);
      head = (head + 1) % capacity;
      const p = history[head];
      p.base.setFromMatrixPosition(racket.matrixWorld);
      p.axis.setFromMatrixColumn(racket.matrixWorld, 1);
      p.across.setFromMatrixColumn(racket.matrixWorld, 0);
      p.time = time;
      p.strength = strength;
      count = Math.min(count + 1, capacity);
    }
  }

  function draw(time) {
    trail.visible = count >= 2;
    if (!trail.visible) return;
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    for (let row = 0; row < count; row++) {
      const p = history[(head + capacity - row) % capacity];
      const fade = p.strength * (1 - smooth(0, lifetime, time - p.time));
      for (let j = 0; j < radii.length; j++) {
        const k = row * width + j;
        point.copy(p.base).addScaledVector(p.axis, radii[j]).applyMatrix4(inverse);
        positions.setXYZ(k, point.x, point.y, point.z);
        color.copy(inner).lerp(edge, clamp(j / (radii.length - 2)));
        colors.setXYZW(k, color.r, color.g, color.b, alpha[j] * fade);
      }
      for (let j = 0; j < offsets.length; j++) {
        const k = row * width + radii.length + j;
        point.copy(p.base).addScaledVector(p.axis, 0.55).addScaledVector(p.across, offsets[j]);
        point.applyMatrix4(inverse);
        positions.setXYZ(k, point.x, point.y, point.z);
        color.copy(inner).lerp(edge, j / (offsets.length - 1));
        colors.setXYZW(k, color.r, color.g, color.b, glow[j] * fade);
      }
    }
    geo.setDrawRange(0, (count - 1) * (width - 2) * 6);
    positions.needsUpdate = colors.needsUpdate = true;
  }
  return { reset, sample, draw };
}

/**
 * Local -Z faces the net and +X is the player's anatomical right.
 * Optional palette fields: primary, accent, shorts, skin, hair, shoes.
 */
export function buildPlayerMesh(THREE, options = {}) {
  const T = THREE;
  const near = options.side !== 'far', facing = near ? 1 : -1;
  const palette = options.palette ?? {};
  const primary = new T.Color(options.primaryColor ?? palette.primary ?? (near ? 0x0ea5e9 : 0xe11d48));
  const accent = new T.Color(options.accentColor ?? palette.accent ?? 0xf8fafc);
  const shortsColor = new T.Color(palette.shorts ?? (near ? 0x112644 : 0x31172a));
  const fabric = (color, roughness = 0.64) => new T.MeshStandardMaterial({ color, roughness });
  const jersey = fabric(primary), trim = fabric(accent), shorts = fabric(shortsColor);
  const skin = fabric(palette.skin ?? (near ? 0xd99768 : 0xf0b58a));
  const hair = fabric(palette.hair ?? (near ? 0x182031 : 0x291d27), 0.85);
  const white = fabric(0xf5f7fa), shoe = fabric(palette.shoes ?? primary);
  const sphere = new T.SphereGeometry(1, 16, 12);

  function joint(parent, name, x = 0, y = 0, z = 0) {
    const node = new T.Group();
    node.name = name;
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }
  function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
    const node = new T.Mesh(geometry, material);
    node.position.set(x, y, z);
    node.castShadow = !material.transparent;
    parent.add(node);
    return node;
  }
  function oval(parent, material, x, y, z, rx, ry, rz) {
    const node = mesh(parent, sphere, material, x, y, z);
    node.scale.set(rx, ry, rz);
    return node;
  }
  function band(parent, material, y, top, bottom, length, depth = 1) {
    const node = mesh(parent, new T.CylinderGeometry(top, bottom, length, 16), material, 0, y);
    node.scale.z = depth;
    return node;
  }

  const group = new T.Group();
  group.name = near ? 'Player_near' : 'Player_far';
  const rig = joint(group, 'Facing');
  rig.rotation.y = near ? 0 : PI;
  const pelvis = joint(rig, 'Pelvis');
  oval(pelvis, shorts, 0, 0.026, 0, 0.191, 0.122, 0.128);
  band(pelvis, shorts, 0.085, 0.173, 0.182, 0.077, 0.72);
  const torso = joint(pelvis, 'Torso', 0, 0.065);
  const shirtMap = shirtTexture(T, primary, accent, shortsColor, near ? '7' : '9');
  const shirt = mesh(torso, contour(T, [
    [-0.018, 0.16, 0.114], [0.003, 0.183, 0.13], [0.13, 0.164, 0.119],
    [0.31, 0.209, 0.143, -0.012], [0.419, 0.237, 0.13],
    [0.476, 0.2, 0.112], [0.517, 0.08, 0.078],
  ], 32), shirtMap ? new T.MeshStandardMaterial({ map: shirtMap, roughness: 0.65 }) : jersey);
  shirt.name = 'Jersey';
  band(torso, trim, 0.511, 0.079, 0.115, 0.026, 0.85);
  band(torso, skin, 0.55, 0.062, 0.068, 0.092);
  const head = joint(torso, 'Head', 0, 0.677, -0.027);
  mesh(head, contour(T, [
    [-0.135, 0, 0, -0.042], [-0.117, 0.066, 0.073, -0.028],
    [-0.065, 0.105, 0.103, -0.012], [0.012, 0.119, 0.121],
    [0.089, 0.101, 0.107], [0.132, 0, 0],
  ], 20), skin);
  for (const sign of [-1, 1]) {
    oval(head, skin, 0.114 * sign, -0.024, 0, 0.021, 0.036, 0.021);
    oval(head, hair, 0.044 * sign, -0.021, -0.11, 0.01, 0.014, 0.007);
    oval(head, hair, 0.046 * sign, 0.002, -0.112, 0.026, 0.006, 0.005).rotation.z = sign * 0.13;
  }
  oval(head, skin, 0, -0.048, -0.113, 0.018, 0.021, 0.016);
  oval(head, hair, 0, 0.042, 0.039, 0.129, 0.134, 0.112);
  oval(head, hair, 0, 0.094, -0.008, 0.133, 0.09, 0.139).rotation.z = 0.16;
  oval(head, hair, -0.045, 0.142, -0.034, 0.101, 0.049, 0.098).rotation.z = -0.28;
  const headband = joint(head, 'Headband', 0, 0.051, 0.007);
  headband.rotation.x = -0.1;
  band(headband, trim, 0, 0.139, 0.135, 0.043, 1.084);
  band(headband, jersey, -0.009, 0.138, 0.137, 0.01, 1.085);

  const thighLength = 0.408, shinLength = 0.402;
  const soleGeo = contour(T, [
    [-0.094, 0, 0], [-0.094, 0.065, 0.126, -0.048],
    [-0.081, 0.074, 0.147, -0.057], [-0.055, 0.071, 0.142, -0.055],
    [-0.053, 0, 0],
  ]);
  const upperGeo = contour(T, [
    [-0.062, 0.07, 0.14, -0.055], [-0.028, 0.071, 0.133, -0.055],
    [-0.002, 0.062, 0.108, -0.034], [0.038, 0.053, 0.064], [0.044, 0, 0],
  ]);
  function makeLeg(sign, name) {
    const hip = joint(pelvis, name + 'Hip', sign * 0.102);
    const knee = joint(hip, name + 'Knee', 0, -thighLength);
    const foot = joint(knee, name + 'Foot', 0, -shinLength);
    band(hip, shorts, -0.082, 0.105, 0.099, 0.27, 1.14);
    band(hip, trim, -0.198, 0.101, 0.1, 0.016, 1.15);
    band(hip, skin, -0.292, 0.081, 0.057, 0.235);
    oval(knee, skin, 0, 0, 0, 0.058, 0.065, 0.061);
    mesh(knee, contour(T, [
      [-0.358, 0.039, 0.04], [-0.246, 0.043, 0.046],
      [-0.13, 0.058, 0.066, 0.011], [-0.055, 0.054, 0.055], [0, 0.052, 0.053],
    ]), skin);
    band(knee, white, -0.329, 0.052, 0.046, 0.173);
    band(knee, jersey, -0.266, 0.053, 0.052, 0.016);
    mesh(foot, soleGeo, white);
    mesh(foot, upperGeo, shoe);
    oval(foot, white, 0, -0.001, -0.096, 0.042, 0.012, 0.054).rotation.x = -0.38;
    return { sign, hip, knee, foot, target: new T.Vector3() };
  }
  const legs = [makeLeg(-1, 'Left'), makeLeg(1, 'Right')];
  function makeArm(sign, name) {
    const shoulder = joint(torso, name + 'Shoulder', sign * 0.227, 0.411);
    const elbow = joint(shoulder, name + 'Elbow', 0, -0.298);
    const wrist = joint(elbow, name + 'Wrist', 0, -0.267);
    oval(shoulder, jersey, 0, -0.009, 0, 0.083, 0.085, 0.093);
    band(shoulder, jersey, -0.075, 0.083, 0.074, 0.135, 1.1);
    band(shoulder, trim, -0.134, 0.076, 0.074, 0.022, 1.11);
    band(shoulder, skin, -0.211, 0.059, 0.044, 0.175);
    oval(elbow, skin, 0, 0, 0, 0.045, 0.049, 0.046);
    band(elbow, skin, -0.134, 0.049, 0.031, 0.269);
    band(elbow, sign > 0 ? jersey : trim, -0.219, 0.044, 0.042, 0.06);
    oval(wrist, skin, 0, -0.016, 0, 0.048, 0.062, 0.046);
    oval(wrist, skin, -sign * 0.031, -0.012, -0.018, 0.023, 0.038, 0.025);
    return { shoulder, elbow, wrist };
  }
  const right = makeArm(1, 'Right'), left = makeArm(-1, 'Left');
  const racket = joint(right.wrist, 'Racket', 0, -0.016);
  const carbon = fabric(0x19273b, 0.28);
  const enamel = new T.MeshStandardMaterial({
    color: primary, emissive: primary, emissiveIntensity: 0.38, metalness: 0.32, roughness: 0.26,
  });
  band(racket, white, 0.014, 0.018, 0.022, 0.191);
  band(racket, carbon, -0.078, 0.023, 0.025, 0.015);
  band(racket, enamel, 0.119, 0.009, 0.019, 0.04);
  band(racket, carbon, 0.26, 0.007, 0.008, 0.253);
  band(racket, trim, 0.356, 0.009, 0.008, 0.043);
  const frame = mesh(racket, new T.TorusGeometry(0.128, 0.012, 8, 40), enamel, 0, 0.525);
  frame.name = 'RacketHead';
  frame.scale.set(0.938, 1.18, 0.83);
  for (const start of [0.17, PI + 0.17]) {
    mesh(frame, new T.TorusGeometry(0.128, 0.013, 8, 12, 0.85), trim).rotation.z = start;
  }
  const strings = texture(T, 128, 128, ctx => {
    ctx.fillStyle = 'rgba(203,237,255,.17)';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 4; i < 128; i += 8) {
      ctx.fillRect(i, 0, 1.4, 128);
      ctx.fillRect(0, i, 128, 1.4);
    }
  });
  mesh(frame, new T.CircleGeometry(0.124, 40), new T.MeshBasicMaterial({
    map: strings, color: 0xe3f7ff, transparent: true, opacity: strings ? 0.83 : 0.32,
    side: T.DoubleSide, depthWrite: false,
  }));
  const ground = makeGround(T, rig, primary);
  const trail = makeTrail(T, group, racket);

  // Analytic two-bone IK keeps the sole planted while the pelvis shifts and breathes.
  const down = new T.Vector3(0, -1, 0);
  const axis = new T.Vector3(), bend = new T.Vector3(), lower = new T.Vector3();
  const orientation = new T.Quaternion();
  const angles = new T.Euler();
  function plant({ hip, knee, foot, target, sign }, lift, jump, dive) {
    axis.copy(target).sub(pelvis.position).sub(hip.position);
    const distance = Math.min(axis.length(), thighLength + shinLength - 0.001);
    axis.normalize();
    const along = (thighLength ** 2 - shinLength ** 2 + distance ** 2) / (2 * distance);
    // Turn the knees out as the legs trail behind a dive, clear of the floor.
    bend.set(sign * (0.32 + 1.8 * dive), 0.1 * dive, -1 + 2.8 * Math.max(0, sign * pose.dive));
    bend.addScaledVector(axis, -bend.dot(axis)).normalize();
    bend.multiplyScalar(Math.sqrt(Math.max(0, thighLength ** 2 - along ** 2))).addScaledVector(axis, along);
    lower.copy(axis).multiplyScalar(distance).sub(bend).normalize();
    hip.quaternion.setFromUnitVectors(down, bend.normalize());
    orientation.setFromUnitVectors(down, lower);
    knee.quaternion.copy(hip.quaternion).invert().multiply(orientation);
    angles.set(-0.29 * lift - 0.52 * jump, -sign * 0.16, 0, 'YXZ');
    foot.quaternion.copy(orientation).invert().multiply(orientation.setFromEuler(angles));
  }

  // Arm angles are absolute in facing space. Converting at each joint keeps the
  // wrist snap independent of the shoulder turn and the elbow flexion.
  function aimArm(arm, upperPitch, upperOut, forePitch, foreOut) {
    orientation.setFromEuler(angles.set(upperPitch, 0, upperOut, 'YXZ'));
    arm.shoulder.quaternion.copy(torso.quaternion).invert().multiply(orientation);
    arm.elbow.quaternion.copy(orientation).invert();
    orientation.setFromEuler(angles.set(forePitch, 0, foreOut, 'YXZ'));
    arm.elbow.quaternion.multiply(orientation);
    arm.wrist.quaternion.copy(orientation).invert();
  }

  let time = 0, phase = 0, lateral = 0, forward = 0, lastTimer = 0;
  let action = '', duration = 0, elapsed = 0, perfect = false, diveSide = 1;
  // These channels also serve as the start pose when a second hit interrupts recovery.
  const pose = {}, start = {};
  function triggerSwing(shotType = 'clear', quality = 'good', poseHint) {
    const dive = quality === 'parry' || poseHint === 'dive_save';
    perfect = quality === 'perfect';
    const smash = shotType === 'smash' || perfect || poseHint === 'jump_smash';
    action = dive ? 'dive' : smash ? 'smash' : shotType;
    duration = action === 'dive' ? 0.65 : action === 'smash' ? 0.64 :
      action === 'drive' ? 0.32 : action === 'clear' ? 0.44 : 0.38;
    elapsed = 0;
    diveSide = lateral < -0.06 ? -1 : 1;
    Object.assign(start, pose);
    trail.reset(quality, dive, smash);
  }

  function animate(dt, vx, vz) {
    time += dt;
    const response = 1 - Math.exp(-16 * dt);
    lateral = mix(lateral, vx * facing / 5.4, response);
    forward = mix(forward, -vz * facing / 5.4, response);
    const speed = clamp(Math.hypot(lateral, forward));
    phase = (phase + dt * (7.5 + 8 * speed) * smooth(0, 0.2, speed)) % TAU;
    const step = Math.sin(phase), beat = Math.cos(phase);
    const breath = Math.sin(time * 3.25 + (near ? 0 : 1.7));
    const sway = step * speed;
    const p = pose;
    p.pitch = -0.16 - 0.19 * forward;
    p.yaw = 0.14 - 0.26 * lateral + 0.12 * sway;
    p.roll = -0.22 * lateral;
    p.height = 0.852 + 0.011 * breath * (1 - speed) - speed * (0.064 + 0.029 * step * step);
    p.jump = p.dive = 0;
    p.upper = 0.46 + 0.29 * sway;
    p.out = 0.43 + 0.13 * speed;
    p.fore = 1.87 + 0.19 * sway;
    p.reach = 0.05 + 0.09 * breath;
    p.racket = 2.57 + 0.069 * breath + 0.15 * sway;
    p.tilt = 0.44 + 0.055 * breath;
    p.turn = -0.31;
    p.left = 0.29 - 0.58 * sway;
    p.spread = -0.46 - 0.26 * speed;
    p.balance = 1.44 - 0.51 * sway;
    p.leftReach = 0.16;
    let light = 0;
    if (action) {
      elapsed += dt;
      const t = clamp(elapsed / duration);
      const overhead = action === 'smash' || action === 'clear';
      const dive = action === 'dive';
      const recover = smooth(dive ? 0.52 : 0.63, 1, t);
      const load = smooth(0, dive ? 0.31 : 0.27, t);
      const hit = smooth(0.26, 0.62, t);
      const snap = smooth(0.34, 0.61, t);
      // Blend from the captured pose, through wind-up and follow-through, to live locomotion.
      function channel(key, windup, finish = windup, progress = hit) {
        const target = mix(windup, finish, progress);
        p[key] = mix(mix(start[key], target, load), p[key], recover);
      }
      if (overhead) {
        const smash = action === 'smash';
        const flight = clamp((t - 0.12) / 0.63);
        const arc = 4 * flight * (1 - flight);
        const crouch = smooth(0, 0.1, t) * (1 - smooth(0.1, 0.24, t));
        const land = smooth(0.71, 0.81, t) * (1 - smooth(0.81, 1, t));
        p.jump = mix(start.jump, arc * (smash ? (perfect ? 0.49 : 0.42) : 0.09), smooth(0, 0.12, t));
        p.height = mix(start.height, p.height, load) - (0.079 * crouch + 0.115 * land) * (smash ? 1 : 0.45);
        channel('dive', 0);
        channel('pitch', 0.36, smash ? -0.61 : -0.32);
        channel('yaw', -0.74, 0.89);
        channel('roll', 0.23, -0.17);
        channel('upper', 2.79, 1.13, smooth(0.37, 0.64, t));
        channel('out', 0.79, -0.26);
        channel('fore', 3.91, 1.17, smooth(0.29, 0.62, t));
        channel('reach', 0.12, -0.45);
        channel('racket', 4.47, smash ? 0.79 : 1.53, snap);
        channel('tilt', 0.44, -0.54, snap);
        channel('turn', -0.24, 0.25);
        channel('left', 2.15, -0.52);
        channel('spread', -0.37, -0.67);
        channel('balance', 2.48, 0.48);
        channel('leftReach', 0.18, -0.19);
      } else if (dive) {
        if (t < 0.08 && Math.abs(lateral) > 0.06) diveSide = Math.sign(lateral);
        const d = diveSide;
        const extend = smooth(0.02, 0.4, t);
        p.dive = mix(start.dive, d, extend) * (1 - recover);
        p.height = mix(mix(start.height, 0.327, extend), p.height, recover);
        channel('jump', 0);
        channel('pitch', -0.98, -0.81);
        channel('yaw', d > 0 ? -0.23 : 1.16);
        channel('roll', -d * 1.18);
        channel('upper', 1.49, 1.29);
        channel('out', d * 0.87, d * 0.8);
        channel('fore', 1.34, 1.23);
        channel('reach', d * 0.67, d * 1.03);
        channel('racket', 1.07, 1.78, snap);
        channel('tilt', d * 1.17, d * 0.47, snap);
        channel('turn', 0.06, -0.34 * d);
        channel('left', -0.74, -0.23);
        channel('spread', -0.92);
        channel('balance', 0.23, 0.6);
        channel('leftReach', -0.67);
      } else {
        const drive = action === 'drive';
        channel('jump', 0);
        channel('dive', 0);
        channel('height', 0.77, 0.831);
        channel('pitch', drive ? -0.18 : -0.39, -0.21);
        channel('yaw', -0.68, 0.72);
        channel('roll', -0.14, 0.08);
        channel('upper', drive ? 0.93 : -0.42, 1.23);
        channel('out', 0.82, -0.2);
        channel('fore', drive ? 1.82 : 0.49, 1.81);
        channel('reach', 0.75, -0.34);
        channel('racket', drive ? 2.24 : 0.57, drive ? 1.77 : 2.27, snap);
        channel('tilt', drive ? 1.24 : 0.61, -0.64, snap);
        channel('turn', -0.56, 0.41);
        channel('left', 0.88, -0.53);
        channel('spread', -0.51, -0.85);
        channel('balance', 1.39, 0.34);
        channel('leftReach', 0.17, -0.51);
      }
      light = smooth(0.21, 0.39, t) * (1 - smooth(0.55, 0.73, t));
      if (t >= 1) action = '';
    }

    const dive = Math.abs(p.dive), air = clamp(p.jump / 0.42);
    const gait = 1 - Math.max(dive, air);
    pelvis.position.set(p.dive * 0.365 + 0.039 * sway * gait, p.height + p.jump, -0.18 * dive);
    torso.rotation.set(p.pitch, p.yaw, p.roll, 'ZXY');
    shirt.scale.z = 1 + 0.027 * breath;
    head.rotation.set(-0.7 * p.pitch, -0.73 * p.yaw, -0.53 * p.roll, 'YXZ');
    for (const leg of legs) {
      const s = leg.sign;
      const lift = Math.max(0, s * beat) * speed * gait;
      leg.target.set(
        s * (0.238 + 0.052 * speed * gait) + s * 0.19 * step * lateral * gait - p.dive * 0.1,
        0.1 + lift * 0.137 + p.jump + air * (s > 0 ? 0.115 : 0.025) + dive * 0.046,
        s * (0.064 - 0.304 * step * forward * gait - 0.18 * air) + 0.245 * dive
      );
      plant(leg, lift, air, dive);
    }
    aimArm(left, p.left, p.spread, p.balance, p.leftReach);
    aimArm(right, p.upper, p.out, p.fore, p.reach);
    racket.rotation.set(p.racket - PI, p.turn, -p.tilt, 'YXZ');
    if (dt > 0) trail.sample(time, light);
  }

  function update(dt = 0, playerState = null) {
    const delta = Number.isFinite(dt) ? Math.max(0, dt) : 0;
    const state = playerState;
    const timer = Number(state?.swingTimer) || 0;
    if (!action && timer > lastTimer + 0.04) {
      triggerSwing(state.swingType ?? 'clear', state.quality, state.poseHint);
    }
    lastTimer = timer;
    const vx = Number.isFinite(state?.vx) ? state.vx : 0;
    const vz = Number.isFinite(state?.vz) ? state.vz : 0;
    const norm = Math.max(1, Math.hypot(vx, vz) / 5.4);
    const x = group.position.x, z = group.position.z;
    const tx = Number.isFinite(state?.x) ? state.x : x;
    const tz = Number.isFinite(state?.z) ? state.z : z;
    // Subsample fast arcs even at 30 fps. Bound work after a suspended browser tab.
    const steps = action ? Math.max(1, Math.ceil(Math.min(delta, 1) * 120)) : 1;
    for (let i = 1; i <= steps; i++) {
      group.position.set(mix(x, tx, i / steps), 0, mix(z, tz, i / steps));
      animate(delta / steps, vx / norm, vz / norm);
    }
    const stamina = state?.stamina ?? 1;
    ground(Number.isFinite(stamina) ? stamina : 1, clamp(pose.jump / 0.49), pelvis, legs);
    trail.draw(time);
  }

  update();
  return { group, triggerSwing, update };
}
