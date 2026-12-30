import * as DefaultTHREE from '../vendor/three.module.js';

export const COURT_DIMENSIONS = {
  LENGTH: 13.4,
  HALF_LENGTH: 6.7,
  SINGLES_WIDTH: 5.18,
  HALF_SINGLES_WIDTH: 2.59,
  DOUBLES_WIDTH: 6.1,
  HALF_DOUBLES_WIDTH: 3.05,
  NET_HEIGHT_CENTER: 1.524,
  NET_HEIGHT_POST: 1.55,
  SHORT_SERVICE_LINE: 1.98,
  LONG_SERVICE_DOUBLES: 5.94,
};

function getNetTopY(x) {
  const ratio = Math.min(1, Math.abs(x) / COURT_DIMENSIONS.HALF_DOUBLES_WIDTH);
  return (
    COURT_DIMENSIONS.NET_HEIGHT_CENTER +
    (COURT_DIMENSIONS.NET_HEIGHT_POST - COURT_DIMENSIONS.NET_HEIGHT_CENTER) *
      ratio *
      ratio
  );
}

function createProceduralCanvas(width, height) {
  if (typeof document === 'undefined' || !document.createElement) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function makeCourtMatTexture(THREE) {
  const canvas = createProceduralCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');

  // Rich BWF emerald PVC base
  ctx.fillStyle = '#14824f';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle matte PVC granular micro-speckle
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright
      ? 'rgba(130, 240, 185, 0.045)'
      : 'rgba(6, 48, 28, 0.055)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint anti-slip micro-weave lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.018)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 512; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeArenaFloorTexture(THREE) {
  const canvas = createProceduralCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#131d2c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle architectural tile seams
  ctx.strokeStyle = 'rgba(148, 179, 214, 0.055)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Subtle tonal grain
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 9000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    ctx.fillStyle =
      rand() > 0.5 ? 'rgba(180, 210, 255, 0.022)' : 'rgba(4, 8, 16, 0.04)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeNetTexture(THREE) {
  const canvas = createProceduralCanvas(512, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 512, 128);

  // Semi-transparent subtle dark tint so net plane reads cleanly against green court
  ctx.fillStyle = 'rgba(12, 18, 28, 0.16)';
  ctx.fillRect(0, 0, 512, 128);

  // Crisp badminton cord grid
  const stepX = 16;
  const stepY = 16;
  ctx.strokeStyle = 'rgba(232, 244, 250, 0.52)';
  ctx.lineWidth = 1.6;
  for (let x = 0; x <= 512; x += stepX) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += stepY) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(512, y + 0.5);
    ctx.stroke();
  }

  // Dark cross-knot accents
  ctx.fillStyle = 'rgba(20, 28, 38, 0.35)';
  for (let x = 0; x <= 512; x += stepX) {
    for (let y = 0; y <= 128; y += stepY) {
      ctx.fillRect(x - 1, y - 1, 2.5, 2.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7.5, 1.8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRacketStringTexture(THREE) {
  const canvas = createProceduralCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  ctx.fillStyle = 'rgba(240, 248, 255, 0.14)';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = 'rgba(245, 250, 255, 0.78)';
  ctx.lineWidth = 1.6;
  for (let i = 8; i < 128; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture(THREE) {
  const canvas = createProceduralCanvas(128, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  grad.addColorStop(0, 'rgba(3, 10, 18, 0.58)');
  grad.addColorStop(0.55, 'rgba(3, 10, 18, 0.26)');
  grad.addColorStop(1, 'rgba(3, 10, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function makeFeatherSkirtTexture(THREE) {
  const canvas = createProceduralCanvas(256, 128);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  // Subtle off-white base skirt translucency (canvas y=0 -> v=1 wide tips, y=128 -> v=0 narrow cork base)
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(232, 242, 255, 0.68)');
  grad.addColorStop(0.65, 'rgba(246, 250, 255, 0.90)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0.98)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // 16 feather quills + crisp vane separation lines
  const feathers = 16;
  const step = 256 / feathers;
  for (let i = 0; i < feathers; i++) {
    const x = i * step;
    // Feather spine (bright white)
    ctx.strokeStyle = 'rgba(255, 255, 255, 1.0)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x + step * 0.5, 0);
    ctx.lineTo(x + step * 0.5, 128);
    ctx.stroke();

    // Subtle gap line between overlapping feathers toward tips
    ctx.strokeStyle = 'rgba(120, 145, 175, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 110);
    ctx.stroke();
  }

  // Horizontal binding thread rings near the narrow cork base
  ctx.strokeStyle = 'rgba(210, 224, 240, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 86);
  ctx.lineTo(256, 86);
  ctx.moveTo(0, 108);
  ctx.lineTo(256, 108);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build the 3D BWF badminton court, net (with animated shake), overhead lights, and arena stands.
 */
export function buildCourtScene(THREE = DefaultTHREE) {
  const group = new THREE.Group();
  group.name = 'BadmintonCourtScene';

  const C = COURT_DIMENSIONS;

  // 1. Arena surround floor (deep slate-blue matte floor)
  const arenaFloorTex = makeArenaFloorTexture(THREE);
  const arenaFloorMat = new THREE.MeshStandardMaterial({
    color: 0x162233,
    map: arenaFloorTex,
    roughness: 0.78,
    metalness: 0.08,
  });
  const arenaFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 54),
    arenaFloorMat
  );
  arenaFloor.rotation.x = -Math.PI / 2;
  arenaFloor.position.y = -0.012;
  arenaFloor.receiveShadow = true;
  group.add(arenaFloor);

  // 2. Outer PVC mat apron (deeper tournament emerald frame)
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x0d5c39,
    roughness: 0.72,
    metalness: 0.04,
  });
  const matApron = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 0.016, 16.4),
    apronMat
  );
  matApron.position.y = -0.008;
  matApron.receiveShadow = true;
  group.add(matApron);

  // Subtle dark slate bevel border around mat
  const borderMat = new THREE.MeshStandardMaterial({
    color: 0x1e2f45,
    roughness: 0.55,
    metalness: 0.2,
  });
  const matBorder = new THREE.Mesh(
    new THREE.BoxGeometry(8.72, 0.012, 16.62),
    borderMat
  );
  matBorder.position.y = -0.01;
  matBorder.receiveShadow = true;
  group.add(matBorder);

  // 3. Main emerald-green anti-slip playing surface
  const courtTex = makeCourtMatTexture(THREE);
  const courtMat = new THREE.MeshStandardMaterial({
    color: 0x168d55,
    map: courtTex,
    roughness: 0.66,
    metalness: 0.03,
  });
  const courtSurface = new THREE.Mesh(
    new THREE.PlaneGeometry(C.DOUBLES_WIDTH + 0.3, C.LENGTH + 0.3),
    courtMat
  );
  courtSurface.rotation.x = -Math.PI / 2;
  courtSurface.position.y = 0.001;
  courtSurface.receiveShadow = true;
  group.add(courtSurface);

  // 4. Precision BWF white court lines
  const lineGroup = new THREE.Group();
  lineGroup.name = 'CourtLines';
  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xf4faf7,
    emissive: 0x2a3c36,
    emissiveIntensity: 0.32,
    roughness: 0.42,
    metalness: 0.02,
  });
  const LW = 0.046; // 46mm crisp visual width
  const LY = 0.0045;

  const addLineX = (z, length, xCenter = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length, LW), lineMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(xCenter, LY, z);
    mesh.receiveShadow = true;
    lineGroup.add(mesh);
  };

  const addLineZ = (x, length, zCenter = 0) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(LW, length), lineMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, LY, zCenter);
    mesh.receiveShadow = true;
    lineGroup.add(mesh);
  };

  const fullW = C.DOUBLES_WIDTH + LW;
  const fullL = C.LENGTH + LW;

  // Back boundary lines (singles long service)
  addLineX(-C.HALF_LENGTH, fullW);
  addLineX(C.HALF_LENGTH, fullW);

  // Doubles long service lines (±5.94m)
  addLineX(-C.LONG_SERVICE_DOUBLES, fullW);
  addLineX(C.LONG_SERVICE_DOUBLES, fullW);

  // Short service lines (±1.98m)
  addLineX(-C.SHORT_SERVICE_LINE, fullW);
  addLineX(C.SHORT_SERVICE_LINE, fullW);

  // Doubles outer sidelines (±3.05m)
  addLineZ(-C.HALF_DOUBLES_WIDTH, fullL);
  addLineZ(C.HALF_DOUBLES_WIDTH, fullL);

  // Singles sidelines (±2.59m)
  addLineZ(-C.HALF_SINGLES_WIDTH, fullL);
  addLineZ(C.HALF_SINGLES_WIDTH, fullL);

  // Center service lines (from short service line to back boundary in each half)
  const centerSegLen = C.HALF_LENGTH - C.SHORT_SERVICE_LINE;
  const centerSegMid = (C.HALF_LENGTH + C.SHORT_SERVICE_LINE) * 0.5;
  addLineZ(0, centerSegLen, centerSegMid);
  addLineZ(0, centerSegLen, -centerSegMid);

  // Subtle net center line guide on court floor
  const netShadowStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(C.DOUBLES_WIDTH + 0.1, 0.03),
    new THREE.MeshBasicMaterial({
      color: 0x093b24,
      transparent: true,
      opacity: 0.45,
    })
  );
  netShadowStrip.rotation.x = -Math.PI / 2;
  netShadowStrip.position.set(0, 0.003, 0);
  lineGroup.add(netShadowStrip);

  group.add(lineGroup);

  // 5. 3D Net Posts & Animated Semi-Transparent Net
  const netAssembly = new THREE.Group();
  netAssembly.name = 'NetAssembly';

  const postMat = new THREE.MeshStandardMaterial({
    color: 0x2a3545,
    roughness: 0.35,
    metalness: 0.72,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4f0,
    roughness: 0.22,
    metalness: 0.88,
  });
  const postBaseMat = new THREE.MeshStandardMaterial({
    color: 0x161f2c,
    roughness: 0.55,
    metalness: 0.45,
  });

  const postX = C.HALF_DOUBLES_WIDTH + 0.06;
  for (const sign of [-1, 1]) {
    const px = sign * postX;
    // Main post shaft
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.026, C.NET_HEIGHT_POST, 14),
      postMat
    );
    post.position.set(px, C.NET_HEIGHT_POST * 0.5, 0);
    post.castShadow = true;
    netAssembly.add(post);

    // Chrome top finial & tension pulley
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.026, 0.04, 14),
      chromeMat
    );
    cap.position.set(px, C.NET_HEIGHT_POST + 0.015, 0);
    netAssembly.add(cap);

    // Heavy T-base counter-weight (placed outside court)
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.065, 0.34),
      postBaseMat
    );
    base.position.set(px + sign * 0.11, 0.0325, 0);
    base.castShadow = true;
    base.receiveShadow = true;
    netAssembly.add(base);

    // Subtle accent band near top of post
    const accent = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.027, 0.06, 14),
      new THREE.MeshStandardMaterial({
        color: 0x10b981,
        emissive: 0x059669,
        emissiveIntensity: 0.35,
        roughness: 0.3,
      })
    );
    accent.position.set(px, C.NET_HEIGHT_POST - 0.18, 0);
    netAssembly.add(accent);
  }

  // Subdivided Net Mesh with realistic catenary sag
  const netWidth = C.DOUBLES_WIDTH + 0.08;
  const netHeight = 0.76;
  const segX = 28;
  const segY = 6;
  const netGeo = new THREE.PlaneGeometry(netWidth, netHeight, segX, segY);
  const posAttr = netGeo.attributes.position;
  const netBasePositions = new Float32Array(posAttr.array.length);

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vyNorm = (posAttr.getY(i) + netHeight * 0.5) / netHeight; // 0 bottom -> 1 top
    const topY = getNetTopY(vx) - 0.045;
    const bottomY = topY - netHeight;
    const finalY = bottomY + vyNorm * (topY - bottomY);
    posAttr.setXYZ(i, vx, finalY, 0);
    netBasePositions[i * 3] = vx;
    netBasePositions[i * 3 + 1] = finalY;
    netBasePositions[i * 3 + 2] = 0;
  }
  posAttr.needsUpdate = true;
  netGeo.computeVertexNormals();

  const netTex = makeNetTexture(THREE);
  const netMat = new THREE.MeshStandardMaterial({
    color: 0xf0f6fa,
    map: netTex,
    transparent: true,
    opacity: 0.88,
    roughness: 0.65,
    metalness: 0.05,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const netMesh = new THREE.Mesh(netGeo, netMat);
  netMesh.name = 'BadmintonNetMesh';
  netMesh.renderOrder = 2;
  netAssembly.add(netMesh);

  // Crisp White Top Tape (also subdivided so it ripples in sync with the net!)
  const tapeHeight = 0.068;
  const tapeGeo = new THREE.PlaneGeometry(netWidth + 0.02, tapeHeight, segX, 1);
  const tapePos = tapeGeo.attributes.position;
  const tapeBasePositions = new Float32Array(tapePos.array.length);
  for (let i = 0; i < tapePos.count; i++) {
    const vx = tapePos.getX(i);
    const isTop = tapePos.getY(i) > 0;
    const topY = getNetTopY(vx);
    const finalY = isTop ? topY : topY - tapeHeight;
    tapePos.setXYZ(i, vx, finalY, 0);
    tapeBasePositions[i * 3] = vx;
    tapeBasePositions[i * 3 + 1] = finalY;
    tapeBasePositions[i * 3 + 2] = 0;
  }
  tapePos.needsUpdate = true;
  tapeGeo.computeVertexNormals();

  const tapeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0x3b4d63,
    emissiveIntensity: 0.25,
    roughness: 0.35,
    side: THREE.DoubleSide,
  });
  const topTapeMesh = new THREE.Mesh(tapeGeo, tapeMat);
  topTapeMesh.castShadow = true;
  netAssembly.add(topTapeMesh);

  // Subtle side white bindings
  const sideBindGeo = new THREE.BoxGeometry(0.032, netHeight + tapeHeight * 0.5, 0.012);
  for (const sign of [-1, 1]) {
    const bind = new THREE.Mesh(sideBindGeo, tapeMat);
    const bx = sign * (netWidth * 0.5);
    const topY = getNetTopY(bx);
    bind.position.set(bx, topY - (netHeight + tapeHeight * 0.5) * 0.5, 0);
    netAssembly.add(bind);
  }

  group.add(netAssembly);

  // 6. Minimalist Championship Perimeter A-Boards (clean dark navy + thin luminous accent strip)
  const barrierGroup = new THREE.Group();
  barrierGroup.name = 'ArenaBarriers';
  const boardBodyMat = new THREE.MeshStandardMaterial({
    color: 0x162235,
    roughness: 0.52,
    metalness: 0.24,
  });
  const boardCapMat = new THREE.MeshStandardMaterial({
    color: 0x253852,
    roughness: 0.4,
    metalness: 0.35,
  });
  const accentStripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  const emeraldStripMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 0.75,
    roughness: 0.2,
  });

  const addBarrier = (x, z, length, rotY, stripMat) => {
    const b = new THREE.Group();
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.72, 0.14),
      boardBodyMat
    );
    panel.position.y = 0.36;
    panel.castShadow = true;
    panel.receiveShadow = true;
    b.add(panel);

    const topCap = new THREE.Mesh(
      new THREE.BoxGeometry(length + 0.02, 0.05, 0.17),
      boardCapMat
    );
    topCap.position.y = 0.73;
    b.add(topCap);

    // Thin horizontal luminous trim line
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(length - 0.16, 0.032, 0.155),
      stripMat
    );
    strip.position.y = 0.56;
    b.add(strip);

    b.position.set(x, 0, z);
    b.rotation.y = rotY;
    barrierGroup.add(b);
  };

  // Far end barrier (clean horizontal framing behind opponent)
  addBarrier(0, -9.8, 12.6, 0, accentStripMat);
  // Side barriers left & right
  addBarrier(-6.4, 0, 18.8, Math.PI / 2, emeraldStripMat);
  addBarrier(6.4, 0, 18.8, Math.PI / 2, emeraldStripMat);
  // Behind near camera subtle backstop (visible in reflections / wide shots)
  addBarrier(0, 10.6, 12.6, 0, accentStripMat);

  group.add(barrierGroup);

  // 7. Minimalist Tiered Stadium Stands & Architectural Atmosphere
  const standsGroup = new THREE.Group();
  standsGroup.name = 'StadiumStands';

  const tierMat = new THREE.MeshStandardMaterial({
    color: 0x101928,
    roughness: 0.85,
    metalness: 0.12,
  });
  const seatBankMat = new THREE.MeshStandardMaterial({
    color: 0x1a2840,
    roughness: 0.7,
    metalness: 0.15,
  });
  const seatHighlightMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    roughness: 0.6,
    metalness: 0.18,
  });
  const aisleGlowMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.45,
  });
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x162133,
    roughness: 0.62,
    metalness: 0.35,
  });

  // Far end tiered stands (keeps upper backdrop dark & clean for white shuttle contrast)
  const farTiers = 6;
  for (let t = 0; t < farTiers; t++) {
    const tierH = 0.62;
    const tierD = 1.25;
    const y = (t + 0.5) * tierH + 0.45;
    const z = -11.4 - t * tierD;
    const width = 24 + t * 1.4;

    const riser = new THREE.Mesh(
      new THREE.BoxGeometry(width, tierH, tierD),
      tierMat
    );
    riser.position.set(0, y, z);
    standsGroup.add(riser);

    // Subtle seat row blocks
    const seats = new THREE.Mesh(
      new THREE.BoxGeometry(width - 1.2, 0.24, 0.44),
      t % 2 === 0 ? seatBankMat : seatHighlightMat
    );
    seats.position.set(0, y + tierH * 0.5 + 0.12, z + 0.18);
    standsGroup.add(seats);

    // Subtle illuminated stair aisle dashes
    for (const ax of [-4.6, 4.6]) {
      const stepGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.03, 0.06),
        aisleGlowMat
      );
      stepGlow.position.set(ax, y + tierH * 0.5 + 0.02, z + tierD * 0.5 + 0.02);
      standsGroup.add(stepGlow);
    }
  }

  // Far upper arena wall / dark matte backdrop panel
  const backWall = new THREE.Mesh(
    new THREE.PlaneGeometry(44, 18),
    new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      roughness: 0.92,
      metalness: 0.05,
    })
  );
  backWall.position.set(0, 9.0, -19.2);
  standsGroup.add(backWall);

  // Subtle horizontal architectural LED ribbon on far upper fascia
  const fasciaStrip = new THREE.Mesh(
    new THREE.BoxGeometry(28, 0.08, 0.1),
    new THREE.MeshBasicMaterial({
      color: 0x1e6091,
      transparent: true,
      opacity: 0.65,
    })
  );
  fasciaStrip.position.set(0, 5.2, -18.8);
  standsGroup.add(fasciaStrip);

  // Left & Right side minimalist tiered stands
  const sideTiers = 4;
  for (const sideSign of [-1, 1]) {
    for (let t = 0; t < sideTiers; t++) {
      const tierH = 0.62;
      const tierW = 1.25;
      const y = (t + 0.5) * tierH + 0.45;
      const x = sideSign * (8.4 + t * tierW);
      const riser = new THREE.Mesh(
        new THREE.BoxGeometry(tierW, tierH, 24),
        tierMat
      );
      riser.position.set(x, y, -1.5);
      standsGroup.add(riser);

      const seats = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.22, 22.8),
        t % 2 === 0 ? seatBankMat : seatHighlightMat
      );
      seats.position.set(
        x - sideSign * 0.16,
        y + tierH * 0.5 + 0.11,
        -1.5
      );
      standsGroup.add(seats);
    }

    // Structural arena pillars along outer flanks
    for (const pz of [-11, -3.5, 4, 11.5]) {
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 13, 0.55),
        pillarMat
      );
      pillar.position.set(sideSign * 13.8, 6.5, pz);
      standsGroup.add(pillar);
    }
  }

  group.add(standsGroup);

  // 8. Overhead Stadium Lighting Trusses & Glowing LED Light Strips
  const lightsGroup = new THREE.Group();
  lightsGroup.name = 'OverheadLightStrips';

  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x1a2538,
    roughness: 0.5,
    metalness: 0.65,
  });
  const ledStripMat = new THREE.MeshBasicMaterial({
    color: 0xf0f9ff,
  });
  const ledGlowMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.32,
  });

  const rigY = 10.2;
  // Twin parallel light gantries flanking the court (authentic BWF anti-glare layout)
  for (const gx of [-4.9, 4.9]) {
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.24, 20),
      trussMat
    );
    beam.position.set(gx, rigY, -0.5);
    lightsGroup.add(beam);

    // Segmented luminous LED fixtures along the gantry
    for (const lz of [-7.2, -3.6, 0, 3.6, 7.2]) {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.08, 2.3),
        ledStripMat
      );
      lamp.position.set(gx, rigY - 0.14, lz);
      lightsGroup.add(lamp);

      const halo = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.04, 2.55),
        ledGlowMat
      );
      halo.position.set(gx, rigY - 0.18, lz);
      lightsGroup.add(halo);
    }
  }

  // Cross-truss rafters connecting the twin gantries
  for (const cz of [-8.5, -2.8, 2.8, 8.5]) {
    const crossBeam = new THREE.Mesh(
      new THREE.BoxGeometry(11.4, 0.18, 0.2),
      trussMat
    );
    crossBeam.position.set(0, rigY + 0.18, cz);
    lightsGroup.add(crossBeam);
  }

  group.add(lightsGroup);

  // Net shake animation state
  let netShakeAmp = 0;
  let netShakePhase = 0;

  function triggerNetShake(intensity = 0.6) {
    const clamped = Math.max(0.15, Math.min(2.0, Number(intensity) || 0.6));
    netShakeAmp = Math.max(netShakeAmp, clamped * 0.12);
    netShakePhase = 0;
  }

  function update(dt = 0) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    if (netShakeAmp > 0.0006) {
      netShakePhase += safeDt * 34;
      netShakeAmp *= Math.exp(-safeDt * 4.8);

      const halfW = netWidth * 0.5;
      for (let i = 0; i < posAttr.count; i++) {
        const bx = netBasePositions[i * 3];
        const by = netBasePositions[i * 3 + 1];
        const edgeFade = Math.cos((bx / halfW) * (Math.PI * 0.5));
        const heightFactor = Math.max(0, Math.min(1, (by - 0.72) / netHeight));
        const wave =
          Math.sin(netShakePhase - Math.abs(bx) * 2.4) *
          netShakeAmp *
          edgeFade *
          (0.35 + 0.65 * heightFactor);
        posAttr.setZ(i, wave);
      }
      posAttr.needsUpdate = true;

      for (let i = 0; i < tapePos.count; i++) {
        const bx = tapeBasePositions[i * 3];
        const edgeFade = Math.cos((bx / halfW) * (Math.PI * 0.5));
        const wave =
          Math.sin(netShakePhase - Math.abs(bx) * 2.4) *
          netShakeAmp *
          edgeFade;
        tapePos.setZ(i, wave);
      }
      tapePos.needsUpdate = true;
    } else if (netShakeAmp > 0) {
      // Snap cleanly back to rest
      netShakeAmp = 0;
      for (let i = 0; i < posAttr.count; i++) {
        posAttr.setZ(i, 0);
      }
      posAttr.needsUpdate = true;
      for (let i = 0; i < tapePos.count; i++) {
        tapePos.setZ(i, 0);
      }
      tapePos.needsUpdate = true;
    }
  }

  return {
    group,
    netMesh,
    triggerNetShake,
    update,
  };
}

/**
 * Build a modern low-poly athletic 3D badminton player with articulated legs, arms, and racket.
 * Local model forward faces +Z; 'near' rotates PI to face -Z (toward net), 'far' faces +Z.
 */
export function buildPlayerMesh(THREE = DefaultTHREE, options = {}) {
  const side = options.side === 'far' ? 'far' : 'near';
  const defaultPrimary = side === 'near' ? 0x0ea5e9 : 0xe11d48;
  const defaultAccent = 0xf8fafc;
  const defaultShorts = side === 'near' ? 0x132238 : 0x261421;

  const primaryColor = new THREE.Color(
    options.primaryColor !== undefined ? options.primaryColor : defaultPrimary
  );
  const accentColor = new THREE.Color(
    options.accentColor !== undefined ? options.accentColor : defaultAccent
  );

  const group = new THREE.Group();
  group.name = `Player_${side}`;

  // Ground contact shadow + subtle athletic indicator ring
  const shadowTex = makeContactShadowTexture(THREE);
  const shadowDisc = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 1.18),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      color: 0x000000,
      transparent: true,
      opacity: shadowTex ? 0.85 : 0.3,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.009;
  group.add(shadowDisc);

  const ringMesh = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.44, 32),
    new THREE.MeshBasicMaterial({
      color: primaryColor,
      transparent: true,
      opacity: side === 'near' ? 0.42 : 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.011;
  group.add(ringMesh);

  // Materials
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    roughness: 0.48,
    metalness: 0.05,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.42,
    metalness: 0.05,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: defaultShorts,
    roughness: 0.62,
    metalness: 0.05,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf1c29b,
    roughness: 0.65,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: side === 'near' ? 0x1b2330 : 0x241920,
    roughness: 0.72,
    metalness: 0.06,
  });
  const shoeSoleMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.5,
  });

  // Character orientation pivot (handles facing + body tilt)
  const rigRoot = new THREE.Group();
  group.add(rigRoot);

  // Body root (handles crouch bob and jump arc on smashes)
  const bodyRoot = new THREE.Group();
  bodyRoot.position.y = 0.88;
  rigRoot.add(bodyRoot);

  // Pelvis / Hips
  const hips = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.16, 0.22),
    shortsMat
  );
  hips.position.y = 0.02;
  hips.castShadow = true;
  bodyRoot.add(hips);

  // Torso pivot (for dynamic swing twist and forward lean)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.08;
  bodyRoot.add(torsoPivot);

  // Athletic V-tapered torso
  const torsoMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.225, 0.165, 0.48, 8),
    jerseyMat
  );
  torsoMesh.scale.set(1.08, 1, 0.68);
  torsoMesh.position.y = 0.25;
  torsoMesh.castShadow = true;
  torsoPivot.add(torsoMesh);

  // Crisp white shoulder yoke & side racing stripes
  const chestStripe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.232, 0.195, 0.14, 8),
    accentMat
  );
  chestStripe.scale.set(1.09, 1, 0.71);
  chestStripe.position.y = 0.39;
  torsoPivot.add(chestStripe);

  // Back athletic chevron stripe (very readable on near player viewed from behind!)
  const backStripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.26, 0.02),
    accentMat
  );
  backStripe.position.set(0, 0.23, -0.135);
  torsoPivot.add(backStripe);

  const backCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.2, 0.024),
    jerseyMat
  );
  backCore.position.set(0, 0.23, -0.138);
  torsoPivot.add(backCore);

  // Neck & Head
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.065, 0.09, 8),
    skinMat
  );
  neck.position.y = 0.52;
  torsoPivot.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.y = 0.66;
  torsoPivot.add(headGroup);

  const head = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.135, 1),
    skinMat
  );
  head.scale.set(0.92, 1.05, 0.96);
  head.castShadow = true;
  headGroup.add(head);

  // Stylized sport hair cap
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.142, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.scale.set(0.96, 1.02, 1.02);
  hair.position.set(0, 0.025, -0.015);
  hair.castShadow = true;
  headGroup.add(hair);

  // Athletic headband in team primary color
  const headband = new THREE.Mesh(
    new THREE.TorusGeometry(0.128, 0.018, 6, 16),
    jerseyMat
  );
  headband.rotation.x = Math.PI / 2 - 0.14;
  headband.position.set(0, 0.045, 0.005);
  headGroup.add(headband);

  // Helper to construct articulated legs
  function createLeg(xOffset) {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOffset, -0.02, 0);
    bodyRoot.add(hipPivot);

    // Shorts leg
    const shortLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.08, 0.24, 8),
      shortsMat
    );
    shortLeg.position.y = -0.11;
    shortLeg.castShadow = true;
    hipPivot.add(shortLeg);

    // Thigh
    const thigh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.062, 0.18, 4, 8),
      skinMat
    );
    thigh.position.y = -0.27;
    thigh.castShadow = true;
    hipPivot.add(thigh);

    // Knee pivot
    const kneePivot = new THREE.Group();
    kneePivot.position.y = -0.4;
    hipPivot.add(kneePivot);

    // Calf
    const calf = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.052, 0.22, 4, 8),
      skinMat
    );
    calf.position.y = -0.14;
    calf.castShadow = true;
    kneePivot.add(calf);

    // White athletic sock
    const sock = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.048, 0.14, 8),
      accentMat
    );
    sock.position.y = -0.32;
    kneePivot.add(sock);

    // Stylized badminton sneaker
    const shoeUpper = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.08, 0.23),
      jerseyMat
    );
    shoeUpper.position.set(0, -0.41, 0.045);
    shoeUpper.castShadow = true;
    kneePivot.add(shoeUpper);

    const shoeSole = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.032, 0.25),
      shoeSoleMat
    );
    shoeSole.position.set(0, -0.45, 0.045);
    kneePivot.add(shoeSole);

    return { hipPivot, kneePivot };
  }

  const leftLeg = createLeg(-0.11);
  const rightLeg = createLeg(0.11);

  // Left (non-racket) balance arm
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.27, 0.43, 0);
  torsoPivot.add(leftShoulder);

  const lSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.058, 0.14, 8),
    jerseyMat
  );
  lSleeve.position.y = -0.05;
  leftShoulder.add(lSleeve);

  const lUpperArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.048, 0.18, 4, 8),
    skinMat
  );
  lUpperArm.position.y = -0.18;
  lUpperArm.castShadow = true;
  leftShoulder.add(lUpperArm);

  const leftElbow = new THREE.Group();
  leftElbow.position.y = -0.29;
  leftShoulder.add(leftElbow);

  const lForearm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.042, 0.18, 4, 8),
    skinMat
  );
  lForearm.position.y = -0.12;
  lForearm.castShadow = true;
  leftElbow.add(lForearm);

  const lWristband = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.044, 0.05, 8),
    accentMat
  );
  lWristband.position.y = -0.21;
  leftElbow.add(lWristband);

  // Right (racket) arm
  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.27, 0.43, 0);
  torsoPivot.add(rightShoulder);

  const rSleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.058, 0.14, 8),
    jerseyMat
  );
  rSleeve.position.y = -0.05;
  rightShoulder.add(rSleeve);

  const rUpperArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.048, 0.18, 4, 8),
    skinMat
  );
  rUpperArm.position.y = -0.18;
  rUpperArm.castShadow = true;
  rightShoulder.add(rUpperArm);

  const rightElbow = new THREE.Group();
  rightElbow.position.y = -0.29;
  rightShoulder.add(rightElbow);

  const rForearm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.042, 0.18, 4, 8),
    skinMat
  );
  rForearm.position.y = -0.12;
  rForearm.castShadow = true;
  rightElbow.add(rForearm);

  const rWristband = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.044, 0.055, 8),
    jerseyMat
  );
  rWristband.position.y = -0.21;
  rightElbow.add(rWristband);

  // 3D Badminton Racket mounted to right wrist
  const racketPivot = new THREE.Group();
  racketPivot.position.set(0, -0.25, 0.02);
  // Default racket extends outward along local +Y of racketPivot (pointing forward/up from wrist)
  racketPivot.rotation.set(Math.PI * 0.42, 0, 0);
  rightElbow.add(racketPivot);

  const gripMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.75,
  });
  const shaftMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.25,
    metalness: 0.75,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: primaryColor,
    emissive: primaryColor,
    emissiveIntensity: 0.18,
    roughness: 0.28,
    metalness: 0.55,
  });

  // Handle grip
  const grip = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.021, 0.18, 8),
    gripMat
  );
  grip.position.y = 0.07;
  racketPivot.add(grip);

  // Carbon shaft
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.007, 0.26, 8),
    shaftMat
  );
  shaft.position.y = 0.28;
  racketPivot.add(shaft);

  // Isometric oval racket head frame (radius ~0.125 stretched to 0.24 x 0.29m for crisp 3D readability)
  const headCenterY = 0.54;
  const frame = new THREE.Mesh(
    new THREE.TorusGeometry(0.125, 0.011, 8, 24),
    frameMat
  );
  frame.scale.set(0.92, 1.18, 0.85);
  frame.position.y = headCenterY;
  frame.castShadow = true;
  racketPivot.add(frame);

  // String bed
  const stringTex = makeRacketStringTexture(THREE);
  const stringBed = new THREE.Mesh(
    new THREE.CircleGeometry(0.12, 20),
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      map: stringTex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  stringBed.scale.set(0.9, 1.15, 1);
  stringBed.position.y = headCenterY;
  racketPivot.add(stringBed);

  // Dynamic racket slash flash arc (visible briefly during impact phase of swings)
  const slashMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const slashArc = new THREE.Mesh(
    new THREE.RingGeometry(0.24, 0.72, 18, 1, -Math.PI * 0.35, Math.PI * 0.75),
    slashMat
  );
  slashArc.position.set(0.18, 0.45, 0.28);
  slashArc.rotation.set(0.2, Math.PI * 0.42, 0);
  torsoPivot.add(slashArc);

  // Base facing: 'near' faces -Z (PI), 'far' faces +Z (0)
  const baseYaw = side === 'near' ? Math.PI : 0;
  rigRoot.rotation.y = baseYaw;

  // Animation state
  let runPhase = 0;
  let idleTime = side === 'near' ? 0 : 1.7;
  let swingActive = false;
  let swingElapsed = 0;
  let swingDuration = 0.36;
  let currentSwingType = 'clear';
  let currentQuality = 'good';
  let lastStateSwingTimer = 0;

  function triggerSwing(shotType = 'clear', quality = 'good') {
    swingActive = true;
    swingElapsed = 0;
    currentSwingType = shotType || 'clear';
    currentQuality = quality || 'good';

    if (currentSwingType === 'smash') {
      swingDuration = 0.44;
    } else if (currentSwingType === 'drive') {
      swingDuration = 0.30;
    } else if (currentSwingType === 'drop') {
      swingDuration = 0.34;
    } else if (currentSwingType === 'serve') {
      swingDuration = 0.38;
    } else {
      swingDuration = 0.38;
    }

    // Configure slash flash color by hit quality
    if (currentQuality === 'parry') {
      slashMat.color.setHex(0x67e8f9);
    } else if (currentQuality === 'perfect') {
      slashMat.color.setHex(0xfde047);
    } else if (currentSwingType === 'smash') {
      slashMat.color.setHex(0xfdba74);
    } else {
      slashMat.color.setHex(0xe0f2fe);
    }
  }

  function update(dt = 0, playerState = null) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    idleTime += safeDt;

    let vx = 0;
    let vz = 0;
    if (playerState) {
      if (Number.isFinite(playerState.x) && Number.isFinite(playerState.z)) {
        group.position.set(playerState.x, 0, playerState.z);
      }
      vx = Number.isFinite(playerState.vx) ? playerState.vx : 0;
      vz = Number.isFinite(playerState.vz) ? playerState.vz : 0;

      // Fallback trigger if caller updates playerState.swingTimer directly
      const st = Number(playerState.swingTimer) || 0;
      if (st > lastStateSwingTimer + 0.04 && !swingActive) {
        triggerSwing(playerState.swingType || 'clear', 'good');
      }
      lastStateSwingTimer = st;
    }

    const speed = Math.hypot(vx, vz);
    const moveRatio = Math.min(1, speed / 4.8);

    // Local velocity relative to player's facing direction
    const forwardSign = side === 'near' ? -1 : 1;
    const localForwardVel = vz * forwardSign;
    const localRightVel = vx * (side === 'near' ? -1 : 1);

    // Smooth torso lean into movement & subtle yaw turn while keeping eyes on net
    const targetYaw = baseYaw - Math.max(-0.34, Math.min(0.34, localRightVel * 0.065));
    rigRoot.rotation.y += (targetYaw - rigRoot.rotation.y) * Math.min(1, safeDt * 12);

    // Leg running animation
    if (moveRatio > 0.06) {
      runPhase += safeDt * (7.5 + moveRatio * 6.5);
    } else {
      // Smoothly return legs to athletic ready stance
      runPhase *= Math.max(0, 1 - safeDt * 8);
    }

    const stride = Math.sin(runPhase) * 0.68 * moveRatio;
    const kneeFlexL = Math.max(0, Math.cos(runPhase)) * 0.58 * moveRatio + 0.14;
    const kneeFlexR = Math.max(0, -Math.cos(runPhase)) * 0.58 * moveRatio + 0.14;

    leftLeg.hipPivot.rotation.x = stride - 0.12;
    leftLeg.kneePivot.rotation.x = kneeFlexL;
    rightLeg.hipPivot.rotation.x = -stride - 0.12;
    rightLeg.kneePivot.rotation.x = kneeFlexR;

    // Vertical body bob (running bounce + subtle breathing idle)
    let jumpOffset = 0;
    const runBounce = Math.abs(Math.sin(runPhase)) * 0.065 * moveRatio;
    const breathBob = Math.sin(idleTime * 3.1) * 0.015 * (1 - moveRatio);

    // Default athletic ready poses for torso & arms
    let torsoPitch = 0.14 + Math.max(-0.12, Math.min(0.18, localForwardVel * 0.03));
    let torsoTwist = 0.12;
    let torsoRoll = -Math.max(-0.18, Math.min(0.18, localRightVel * 0.035));

    let lShX = -0.35 - stride * 0.45;
    let lShZ = -0.25;
    let lElX = -0.65;

    let rShX = -0.78 + Math.sin(idleTime * 3.1) * 0.05;
    let rShY = 0.12;
    let rShZ = 0.24;
    let rElX = -0.92;
    let racketPitch = Math.PI * 0.36;
    let racketRoll = 0.15;

    let slashOpacity = 0;

    if (swingActive) {
      swingElapsed += safeDt;
      const t = Math.min(1, swingElapsed / swingDuration);
      if (t >= 1) {
        swingActive = false;
      }

      if (currentSwingType === 'smash') {
        // Explosive jump smash: windup -> leap & whip down -> follow-through
        const jumpArc = Math.sin(Math.min(1, t * 1.15) * Math.PI);
        const jumpPeak = currentQuality === 'perfect' ? 0.46 : 0.34;
        jumpOffset = Math.max(0, jumpArc) * jumpPeak;

        if (t < 0.28) {
          const p = t / 0.28;
          torsoPitch = 0.14 - 0.38 * p;
          torsoTwist = -0.68 * p;
          rShX = -0.78 - 2.35 * p;
          rShZ = 0.24 + 0.38 * p;
          rElX = -0.92 - 0.55 * p;
          lShX = -0.35 - 1.45 * p;
          lShZ = -0.38;
        } else if (t < 0.58) {
          const p = (t - 0.28) / 0.3;
          const whip = 1 - Math.pow(1 - p, 3);
          torsoPitch = -0.24 + 0.66 * whip;
          torsoTwist = -0.68 + 1.48 * whip;
          rShX = -3.13 + 3.25 * whip;
          rShZ = 0.62 - 0.85 * whip;
          rElX = -1.47 + 1.28 * whip;
          racketPitch = Math.PI * (0.28 + 0.32 * whip);
          lShX = -1.8 + 1.9 * whip;
          slashOpacity = Math.sin(p * Math.PI) * (currentQuality === 'perfect' ? 0.92 : 0.62);
          slashArc.rotation.set(0.35 - p * 1.4, Math.PI * 0.48, -0.25);
        } else {
          const p = (t - 0.58) / 0.42;
          const ease = 1 - p;
          torsoPitch = 0.14 + 0.28 * ease;
          torsoTwist = 0.12 + 0.68 * ease;
          rShX = -0.78 + 0.9 * ease;
          rShZ = 0.24 - 0.47 * ease;
          rElX = -0.92 + 0.73 * ease;
          lShX = -0.35 + 0.45 * ease;
        }
      } else if (currentSwingType === 'clear') {
        // High sweeping overhead clear
        jumpOffset = Math.sin(t * Math.PI) * 0.14;
        if (t < 0.3) {
          const p = t / 0.3;
          torsoPitch = 0.12 - 0.3 * p;
          torsoTwist = -0.58 * p;
          rShX = -0.78 - 2.2 * p;
          rShZ = 0.24 + 0.35 * p;
          rElX = -1.2;
          lShX = -0.35 - 1.2 * p;
        } else if (t < 0.65) {
          const p = (t - 0.3) / 0.35;
          const ease = 1 - Math.pow(1 - p, 2);
          torsoPitch = -0.18 + 0.36 * ease;
          torsoTwist = -0.58 + 1.2 * ease;
          rShX = -2.98 + 2.65 * ease;
          rShZ = 0.59 - 0.72 * ease;
          rElX = -1.2 + 0.9 * ease;
          lShX = -1.55 + 1.4 * ease;
          slashOpacity = Math.sin(p * Math.PI) * 0.42;
          slashArc.rotation.set(-0.2 - p * 1.1, Math.PI * 0.45, -0.15);
        } else {
          const p = (t - 0.65) / 0.35;
          const ease = 1 - p;
          torsoTwist = 0.12 + 0.5 * ease;
          rShX = -0.78 + 0.45 * ease;
          rShZ = 0.24 - 0.37 * ease;
          rElX = -0.92 + 0.62 * ease;
        }
      } else if (currentSwingType === 'drive') {
        // Crisp horizontal flat drive sweep
        if (t < 0.26) {
          const p = t / 0.26;
          torsoTwist = -0.72 * p;
          rShX = -0.85 - 0.35 * p;
          rShY = -0.95 * p;
          rShZ = 0.85 * p + 0.24;
          rElX = -0.65;
          racketRoll = 0.85 * p;
        } else if (t < 0.62) {
          const p = (t - 0.26) / 0.36;
          const whip = 1 - Math.pow(1 - p, 3);
          torsoTwist = -0.72 + 1.56 * whip;
          rShX = -1.2 + 0.32 * whip;
          rShY = -0.95 + 2.05 * whip;
          rShZ = 1.09 - 1.15 * whip;
          rElX = -0.65 + 0.35 * whip;
          racketRoll = 0.85 - 1.2 * whip;
          slashOpacity = Math.sin(p * Math.PI) * (currentQuality === 'parry' ? 0.9 : 0.56);
          slashArc.rotation.set(Math.PI * 0.45, 0.2, -0.6 + p * 1.4);
        } else {
          const p = (t - 0.62) / 0.38;
          const ease = 1 - p;
          torsoTwist = 0.12 + 0.72 * ease;
          rShY = 0.12 + 0.98 * ease;
          rShZ = 0.24 - 0.3 * ease;
          rElX = -0.92 + 0.62 * ease;
        }
      } else {
        // 'drop' (net slice/lift) or 'serve' (low underhand flick)
        const isServe = currentSwingType === 'serve';
        if (t < 0.32) {
          const p = t / 0.32;
          torsoPitch = 0.14 + (isServe ? 0.18 : 0.28) * p;
          torsoTwist = -0.35 * p;
          rShX = -0.78 + 1.12 * p; // draw arm down/back
          rShZ = 0.24 + 0.18 * p;
          rElX = -0.45;
          racketPitch = Math.PI * (0.36 + 0.24 * p);
        } else if (t < 0.68) {
          const p = (t - 0.32) / 0.36;
          const ease = 1 - Math.pow(1 - p, 2);
          torsoPitch = (isServe ? 0.32 : 0.42) - 0.22 * ease;
          torsoTwist = -0.35 + 0.72 * ease;
          rShX = 0.34 - 1.75 * ease; // smooth upward scoop/flick
          rShZ = 0.42 - 0.35 * ease;
          rElX = -0.45 - 0.42 * ease;
          racketPitch = Math.PI * (0.6 - 0.32 * ease);
          slashOpacity = Math.sin(p * Math.PI) * 0.32;
          slashArc.rotation.set(0.65 - p * 0.9, Math.PI * 0.44, 0.1);
        } else {
          const p = (t - 0.68) / 0.32;
          const ease = 1 - p;
          torsoPitch = 0.14 + 0.08 * ease;
          torsoTwist = 0.12 + 0.25 * ease;
          rShX = -0.78 - 0.63 * ease;
          rShZ = 0.24 - 0.17 * ease;
        }
      }
    }

    // Apply transforms
    bodyRoot.position.y = 0.86 + runBounce + breathBob + jumpOffset;
    torsoPivot.rotation.set(torsoPitch, torsoTwist, torsoRoll);

    leftShoulder.rotation.set(lShX, 0, lShZ);
    leftElbow.rotation.x = lElX;

    rightShoulder.rotation.set(rShX, rShY, rShZ);
    rightElbow.rotation.x = rElX;
    racketPivot.rotation.set(racketPitch, 0, racketRoll);

    slashMat.opacity = slashOpacity;
    slashArc.visible = slashOpacity > 0.02;

    // Contact shadow shrinks slightly while jumping
    const shadowScale = Math.max(0.55, 1 - jumpOffset * 0.65);
    shadowDisc.scale.set(shadowScale, shadowScale, 1);
  }

  return {
    group,
    triggerSwing,
    update,
  };
}

/**
 * Build a detailed 3D shuttlecock (white cork nose + conical feather skirt).
 * Local +Z points along cork nose (direction of flight); feathers trail along -Z.
 */
export function buildShuttleMesh(THREE = DefaultTHREE) {
  const group = new THREE.Group();
  group.name = 'Shuttlecock';

  const body = new THREE.Group();
  // Scaled ~2.4x real physical size so it reads razor-sharp on mobile 390x844 & desktop
  body.scale.setScalar(2.45);
  group.add(body);

  // Rounded white leather cork tip (facing +Z)
  const corkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x3b4859,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    metalness: 0.05,
  });
  const corkHemisphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.0155, 14, 10),
    corkMat
  );
  corkHemisphere.position.z = 0.022;
  corkHemisphere.scale.set(1, 1, 1.08);
  body.add(corkHemisphere);

  // Crisp crimson-red championship cork band
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0xe11d48,
    emissive: 0x881337,
    emissiveIntensity: 0.25,
    roughness: 0.4,
  });
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0148, 0.0152, 0.009, 14),
    bandMat
  );
  band.rotation.x = Math.PI / 2;
  band.position.z = 0.012;
  body.add(band);

  // Conical feather skirt (open-ended cylinder wider at -Z tail, narrow at +Z cork)
  const skirtTex = makeFeatherSkirtTexture(THREE);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: skirtTex,
    emissive: 0x475569,
    emissiveIntensity: 0.4,
    roughness: 0.45,
    transparent: true,
    opacity: 0.94,
    side: THREE.DoubleSide,
  });
  // CylinderGeometry: radiusTop (+Y), radiusBottom (-Y). Rotate -PI/2 around X so +Y -> -Z (wide tail) and -Y -> +Z (narrow cork)
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.0135, 0.068, 16, 1, true),
    skirtMat
  );
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.z = -0.026;
  body.add(skirt);

  // Subtle rim ring at open end of feathers for silhouette polish
  const rimRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.0355, 0.0014, 6, 16),
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.72,
    })
  );
  rimRing.position.z = -0.059;
  body.add(rimRing);

  // Subtle soft visibility halo around shuttlecock (changes tint on perfect/parry)
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glowCore = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 10), glowMat);
  glowCore.position.z = 0.005;
  body.add(glowCore);

  // Reusable math helpers (zero per-frame allocations)
  const forwardAxis = new THREE.Vector3(0, 0, 1);
  const velDir = new THREE.Vector3();
  const targetQuat = new THREE.Quaternion();
  const restQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(0.65, 0, 0)
  );
  let spinAngle = 0;

  function update(shuttleState) {
    if (!shuttleState || !shuttleState.pos) return;

    const { pos, vel, inFlight, quality, shotType } = shuttleState;
    group.position.set(
      Number(pos.x) || 0,
      Number(pos.y) || 0,
      Number(pos.z) || 0
    );

    if (inFlight && vel) {
      const vx = Number(vel.x) || 0;
      const vy = Number(vel.y) || 0;
      const vz = Number(vel.z) || 0;
      const speedSq = vx * vx + vy * vy + vz * vz;
      if (speedSq > 0.04) {
        velDir.set(vx, vy, vz).normalize();
        targetQuat.setFromUnitVectors(forwardAxis, velDir);
        group.quaternion.slerp(targetQuat, 0.42);
      }
      spinAngle += 0.24;
      body.rotation.z = spinAngle;
    } else {
      group.quaternion.slerp(restQuat, 0.25);
    }

    // Subtle visual charge glow for high-power / parry shots
    if (inFlight && quality === 'parry') {
      glowMat.color.setHex(0x67e8f9);
      glowMat.opacity = 0.48;
      glowCore.scale.setScalar(1.38);
    } else if (inFlight && (quality === 'perfect' || shotType === 'smash')) {
      glowMat.color.setHex(quality === 'perfect' ? 0xfde047 : 0xfdba74);
      glowMat.opacity = quality === 'perfect' ? 0.5 : 0.34;
      glowCore.scale.setScalar(quality === 'perfect' ? 1.42 : 1.18);
    } else {
      glowMat.color.setHex(0xf0f9ff);
      glowMat.opacity = 0.2;
      glowCore.scale.setScalar(1.0);
    }
  }

  return {
    group,
    update,
  };
}
