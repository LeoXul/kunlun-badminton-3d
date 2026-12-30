import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COURT, PHYSICS, SHOT_TYPES, getNetHeightAt, createShuttleState, createPlayerState,
  createMatchState, resetForServe, isInBounds, stepShuttle, predictLandingPoint,
  computeShotVelocity, evaluateHitWindow, executeHit, resolvePoint, applySoftMoveAssist, updatePlayerMovement,
} from '../shared/physics.js';
import { AI_PRESETS, createAIController } from '../src/ai.js';

function close(a, b, tolerance = 1e-9) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} 与 ${b} 相差至少 ${tolerance}`);
}

function setup(server = 'near') {
  const near = createPlayerState('near'), far = createPlayerState('far');
  const match = createMatchState({ server }), shuttle = createShuttleState();
  resetForServe(match, near, far, shuttle);
  return { near, far, match, shuttle };
}

function shot(type, pos, aim = 0, quality = 0.7) {
  const lastHitter = pos.z > 0 ? 'near' : 'far';
  const { vx, vy, vz } = computeShotVelocity(lastHitter, pos, type, aim, quality);
  return createShuttleState({
    pos, vel: { x: vx, y: vy, z: vz }, inFlight: true, lastHitter, shotType: type, quality,
  });
}

test('网高、单打边界、半场限制和斜向移动速度', () => {
  close(getNetHeightAt(0), 1.524);
  for (const sign of [-1, 1]) {
    close(getNetHeightAt(sign * 3.05), 1.55);
    const side = sign === 1 ? 'near' : 'far';
    assert.ok(isInBounds(-2.59, 6.7 * sign, side));
    assert.ok(!isInBounds(2.591, 6.7 * sign));
    assert.ok(!isInBounds(0, 6.701 * sign));
    assert.ok(!isInBounds(0, -3 * sign, side));
    const player = createPlayerState(side);
    updatePlayerMovement(player, 1, 1, 0.1);
    close(Math.hypot(player.vx, player.vz), 5.4);
    updatePlayerMovement(player, -1, -sign, 5);
    assert.ok(player.z * sign > 0 && Math.abs(player.x) <= COURT.HALF_DOUBLES_WIDTH);
    updatePlayerMovement(player, 0, sign, 5);
    assert.ok(player.z * sign <= COURT.HALF_LENGTH);
  }
});

test('微吸附朝两侧各自的接球位转向，保留摇杆推幅且斜向不超速', () => {
  const shuttle = createShuttleState({ inFlight: true });
  for (const side of ['near', 'far']) {
    const player = createPlayerState(side);
    const sign = side === 'near' ? 1 : -1;
    const landing = { side, inBounds: true, time: 0.8, x: 1, z: player.z };
    const move = applySoftMoveAssist(player, 0.5, 0, shuttle, landing);
    assert.ok(move.assisted && move.moveX > 0);
    assert.ok(move.moveZ * sign > 0 && move.moveZ * sign < 0.35 * move.moveX);
    close(Math.hypot(move.moveX, move.moveZ), 0.5);
    const diagonal = applySoftMoveAssist(player, 1, sign, shuttle, landing);
    assert.ok(diagonal.assisted && diagonal.moveX > Math.abs(diagonal.moveZ));
    close(Math.hypot(diagonal.moveX, diagonal.moveZ), 1);
  }
});

test('微吸附随距离缩小而衰减，遵守距离、剩余时间和强度设置', () => {
  const player = createPlayerState('near'), shuttle = createShuttleState({ inFlight: true });
  const move = (x, time = 1.25, strength) => applySoftMoveAssist(player, 0.6, 0.8, shuttle,
    { side: 'near', inBounds: true, x, z: 3.25, time }, { strength });
  const closeMove = move(0.22), farMove = move(2.5);
  assert.ok(closeMove.assisted && farMove.assisted);
  assert.ok(closeMove.moveX > 0.6 && closeMove.moveX < farMove.moveX);
  close(farMove.moveX, move(2.5, 1.25, 0.30).moveX);
  assert.ok(move(2.5, 1.25, 0.5).moveX > farMove.moveX);
  for (const result of [move(0.21), move(2.51), move(1, 1.26), move(1, 1, 0)]) {
    assert.deepEqual(result, { moveX: 0.6, moveZ: 0.8, assisted: false });
  }
});

test('静止、反向、偏离接球方向或无有效己方落点时原样保留输入', () => {
  const player = createPlayerState('near'), shuttle = createShuttleState({ inFlight: true });
  const landing = { side: 'near', inBounds: true, time: 0.6, x: 1, z: 3.25 };
  for (const [moveX, moveZ] of [[0, 0], [0.15, 0], [-1, 0], [0.1, 0.8]]) {
    assert.deepEqual(applySoftMoveAssist(player, moveX, moveZ, shuttle, landing),
      { moveX, moveZ, assisted: false });
  }
  for (const [p, s, l] of [
    [null, shuttle, landing], [player, null, landing], [player, shuttle, null],
    [player, createShuttleState(), landing], [player, shuttle, { ...landing, inBounds: false }],
    [{ ...player, z: 0.5 }, shuttle, { ...landing, side: 'far', z: -0.5 }],
  ]) {
    assert.deepEqual(applySoftMoveAssist(p, 1, -0.5, s, l), { moveX: 1, moveZ: -0.5, assisted: false });
  }
});

test('120 Hz 固定步长，二次阻力快速减速，高远球末段陡降', () => {
  assert.equal(PHYSICS.DT, 1 / 120);
  assert.equal(PHYSICS.DRAG_K, 0.22);
  const fast = createShuttleState({ pos: { y: 3 }, vel: { x: 60 }, inFlight: true });
  const copy = createShuttleState(fast);
  stepShuttle(fast, 0.25);
  for (let i = 0; i < 36; i++) stepShuttle(copy, 1 / 144);
  assert.deepEqual(fast, copy);
  // 短时间水平飞行的速度接近忽略重力时的解析解。
  close(fast.vel.x, 60 / (1 + 0.22 * 60 * 0.25), 0.05);
  assert.ok(fast.speed < 15 && fast.vel.y < 0);

  const high = shot('clear', { x: 0, y: 2.65, z: 4 });
  const t = predictLandingPoint(high).time;
  stepShuttle(high, t - 0.03);
  assert.ok(high.inFlight && high.pos.y < 0.3);
  assert.ok(-high.vel.y > 4 * Math.abs(high.vel.z));
});

test('高速过网、网带擦碰和撞网判负，同一子步先落地时不再判网', () => {
  for (const y of [1.1, 1.54, 1.7]) {
    const s = createShuttleState({
      pos: { y, z: -0.1 }, vel: { z: 45 }, inFlight: true, lastHitter: 'far',
    });
    const prediction = predictLandingPoint(s);
    const result = stepShuttle(s, PHYSICS.DT);
    assert.equal(result.crossedNet, y === 1.7);
    assert.equal(prediction.crossesNet, result.crossedNet);
    assert.equal(result.netClip, y === 1.54);
    assert.equal(result.hitNet, y < 1.7);
    assert.equal(s.touchedNet, result.hitNet);
    if (result.hitNet) {
      assert.ok(result.landed && !s.inFlight && !prediction.inBounds);
      close(s.pos.z, 0);
      const m = createMatchState({ server: 'far' });
      const point = resolvePoint(m, result, s);
      assert.equal(point.scorer, 'near');
      assert.equal(point.reason, 'net');
      assert.equal(m.server, 'near');
      assert.deepEqual(m.score, { near: 1, far: 0 });
    }
  }
  const low = createShuttleState({
    pos: { y: 0.01, z: 0.1 }, vel: { y: -10, z: -25 }, inFlight: true,
  });
  const result = stepShuttle(low);
  assert.ok(result.landed && result.landPos.z > 0 && !result.hitNet);
});

test('压线得分，边线外、底线外和落在己方均失分', () => {
  for (const [x, z, scorer] of [
    [2.59, -6.7, 'near'], [2.6, -3, 'far'], [0, -6.71, 'far'], [1, 1, 'far'],
  ]) {
    const m = createMatchState();
    const result = resolvePoint(m, { landed: true, landPos: { x, z } }, { lastHitter: 'near' });
    assert.equal(result.scorer, scorer);
    assert.equal(m.server, scorer);
    assert.equal(m.score[scorer], 1);
    assert.equal(m.phase, 'point_over');
  }
  const out = createShuttleState({
    pos: { y: 3, z: 1 }, vel: { x: 12, z: -10 }, lastHitter: 'near', inFlight: true,
  });
  assert.equal(predictLandingPoint(out).inBounds, false);
  const result = stepShuttle(out, 3);
  assert.ok(result.landed && result.crossedNet && !result.hitNet);
  assert.equal(resolvePoint(createMatchState(), result, out).scorer, 'far');
});

test('11 分制，10 平后须领先 2 分，14 平后第 15 分直接获胜', () => {
  for (const [near, far, scorer, won] of [
    [9, 0, 'near', false], [10, 9, 'near', true], [10, 10, 'near', false],
    [10, 11, 'far', true], [13, 13, 'far', false], [14, 14, 'near', true],
  ]) {
    const m = createMatchState({ score: { near, far } });
    const landPos = { x: 0, z: scorer === 'near' ? -4 : 4 };
    const result = resolvePoint(m, { landed: true, landPos }, { lastHitter: scorer });
    assert.equal(result.matchOver, won);
    assert.equal(result.winner, won ? scorer : null);
    assert.equal(m.winner, result.winner);
    assert.equal(m.phase, won ? 'match_over' : 'point_over');
    if (won) {
      const score = { ...m.score };
      resolvePoint(m, { landed: true, landPos }, { lastHitter: scorer });
      assert.deepEqual(m.score, score);
    }
  }
});

test('双向五种球路、完美重杀和弹反均过网落在单打区，预测误差 < 0.08 m', t => {
  assert.deepEqual(SHOT_TYPES, ['clear', 'drive', 'drop', 'smash', 'serve']);
  const profiles = [...SHOT_TYPES.map(type => [type, 0.7]), ['smash', 1], ['drive', 1.2]];
  let count = 0, maxError = 0;
  for (const sign of [-1, 1])
  for (const z of [0.5, 1.8, 2.7, 4.5, 6.7])
  for (const y of [0.5, 1.1, 1.8, 2.65, 2.95])
  for (const x of [-2.59, 0, 2.59])
  for (const aim of [-0.85, -0.6, -0.25, 0, 0.25, 0.6, 0.85])
  for (const [type, quality] of profiles) {
    const s = shot(type, { x, y, z: sign * z }, aim, quality);
    const prediction = predictLandingPoint(s);
    const result = stepShuttle(s, 8);
    const side = sign === 1 ? 'far' : 'near';
    assert.ok(result.landed && result.crossedNet && !result.hitNet
      && isInBounds(s.pos.x, s.pos.z, side), JSON.stringify({ type, quality, x, y, z, sign, aim, result }));
    assert.ok(prediction.inBounds && prediction.crossesNet && prediction.side === side);
    close(s.pos.x, aim * (COURT.HALF_SINGLES_WIDTH - 0.12), 0.004);
    maxError = Math.max(maxError, Math.hypot(prediction.x - s.pos.x, prediction.z - s.pos.z));
    count++;
  }
  assert.ok(maxError < 0.08);
  t.diagnostic(`${count} 组轨迹，最大落点误差 ${maxError.toFixed(6)} m`);
});

test('高远深、平抽快、劈吊短、重杀向下、发球越过前发球线', () => {
  const origin = { x: 0, y: 2.65, z: 4 };
  const clear = shot('clear', origin), drive = shot('drive', origin);
  const drop = shot('drop', origin), smash = shot('smash', origin);
  const serve = shot('serve', { x: 0.8, y: 1.1, z: 2.7 }, -0.5);
  const high = predictLandingPoint(clear), flat = predictLandingPoint(drive);
  assert.ok(high.z < -5.8 && high.apexY > 4.5);
  assert.ok(flat.apexY < 3 && flat.time < high.time * 0.6 && flat.z < -4);
  assert.ok(predictLandingPoint(drop).z > -COURT.SHORT_SERVICE_LINE);
  assert.ok(smash.vel.y < -5 && smash.speed > drive.speed);
  assert.ok(predictLandingPoint(smash).time < flat.time);
  assert.ok(predictLandingPoint(serve).z < -COURT.SHORT_SERVICE_LINE);
  const before = structuredClone(clear);
  assert.equal(predictLandingPoint(clear, 0.1).time, 0.1);
  assert.deepEqual(clear, before);
  stepShuttle(clear, 0.37);
  const mid = predictLandingPoint(clear);
  while (clear.inFlight) stepShuttle(clear, 1 / 57);
  assert.ok(Math.hypot(mid.x - clear.pos.x, mid.z - clear.pos.z) < 0.08);
});

test('发球权、回合重置、击球快照及禁止同方连击', () => {
  const { match, near, far, shuttle } = setup('far');
  assert.ok(!shuttle.inFlight && shuttle.pos.z < 0 && shuttle.pos.x === far.x);
  assert.equal(executeHit(shuttle, near, 'serve', 0, 0, match).ok, false);
  const result = executeHit(shuttle, far, 'clear', 0.4, 250, match);
  assert.ok(result.ok && result.isServe && result.shotType === 'serve');
  assert.equal(result.timingLabel, 'SERVE');
  assert.equal(match.phase, 'rally');
  assert.equal(match.rallyCount, 1);
  assert.equal(result.vel.vz, shuttle.vel.z);
  assert.ok(result.vel.vz > 0);
  assert.equal(executeHit(shuttle, far, 'smash', 0, 260, match).ok, false);
  const land = stepShuttle(shuttle, 4);
  assert.ok(result.pos.z < 0 && shuttle.pos.z > 0);
  resolvePoint(match, land, shuttle);
  resetForServe(match, near, far, shuttle);
  assert.equal(match.score.far, 1);
  assert.equal(match.rallyCount, 0);
  assert.equal(match.stats.longestRally, 1);
  assert.ok(!shuttle.inFlight && shuttle.speed === 0 && match.phase === 'serve');
});

test('手游容错范围、黄金高点击球和低位救杀弹反互斥', () => {
  const player = createPlayerState('near');
  const m = createMatchState();
  m.phase = 'rally';
  const s = createShuttleState({
    pos: { x: 1.54, y: 2.5, z: player.z + 1.44 }, vel: { y: -4, z: 5 },
    lastHitter: 'far', shotType: 'clear', inFlight: true,
  });
  const window = () => evaluateHitWindow(player, s, m);
  assert.ok(window().canHit && !window().isPerfectWindow);
  s.pos.x = 1.56;
  assert.ok(!window().canHit);
  s.pos.x = 0;
  s.pos.z = player.z + 1.46;
  assert.ok(!window().canHit);
  s.pos.z = player.z;
  s.pos.y = 3;
  assert.ok(!window().canHit);
  s.pos.y = 2.5;
  s.vel.y = 2;
  assert.ok(window().canHit && !window().isPerfectWindow);
  s.vel.y = -3;
  assert.ok(window().isPerfectWindow && !window().isParryWindow);
  assert.equal(window().recommendedShot, 'smash');
  const normal = shot('smash', s.pos);
  const perfect = executeHit(s, player, 'smash', 0, 510, m);
  assert.ok(perfect.ok && perfect.quality >= 0.98 && perfect.speed > normal.speed * 1.1);
  assert.equal(perfect.timingLabel, 'PERFECT SMASH!');
  assert.equal(m.stats.nearPerfects, 1);
  assert.equal(m.stats.nearSmashes, 1);

  s.lastHitter = 'far';
  s.pos.y = 0.85;
  s.vel = { x: 0, y: -8, z: 18 };
  s.shotType = 'drive';
  assert.ok(!window().isParryWindow);
  s.shotType = 'smash';
  assert.ok(window().isParryWindow && !window().isPerfectWindow);
  const drive = shot('drive', s.pos);
  const parry = executeHit(s, player, 'drive', 0, 1080, m);
  assert.ok(parry.ok && parry.quality >= 1.15 && parry.speed > drive.speed);
  assert.equal(parry.timingLabel, 'PARRY!');
  assert.equal(m.stats.nearParries, 1);
  assert.equal(predictLandingPoint(s).side, 'far');
});

test('普通击球在 0.65 分时标为 GOOD，低于阈值标为 LATE，未命中无标签', () => {
  const player = createPlayerState('near');
  for (const [y, label] of [[2.5, 'GOOD'], [25 / 24, 'GOOD'], [1, 'LATE'], [3, null]]) {
    const shuttle = createShuttleState({
      pos: { y, z: player.z }, vel: { y: -2 }, inFlight: true, lastHitter: 'far', shotType: 'clear',
    });
    const { timingScore } = evaluateHitWindow(player, shuttle);
    if (y === 25 / 24) close(timingScore, 0.65);
    const result = executeHit(shuttle, player, 'drive');
    assert.equal(result.ok, label !== null);
    assert.equal(result.timingLabel, label);
    if (result.ok) close(result.quality, 0.55 + timingScore * 0.3);
  }
});

test('四档 AI 均能发球、跑位、接发并连续对打，切档后重置反应计时', t => {
  assert.deepEqual(Object.keys(AI_PRESETS), ['rookie', 'club', 'provincial', 'master']);
  // 固定决策样本，避免随机的预判失误造成测试偶发失败。
  t.mock.method(Math, 'random', () => 0.5);
  const dt = 1 / 60;
  for (const id of Object.keys(AI_PRESETS)) {
    const { near, far, match, shuttle } = setup('far');
    const server = createAIController(id), receiver = createAIController();
    receiver.setDifficulty(id);
    assert.equal(server.getDifficulty(), id);
    assert.equal(receiver.getDifficulty(), id);
    let moved = false;
    for (let frame = 0; frame < 1800 && match.rallyCount < 10; frame++) {
      const now = 1000 * frame * dt;
      for (const [ai, player, other] of [[server, far, near], [receiver, near, far]]) {
        const cmd = ai.update(dt, player, other, shuttle, match, now);
        assert.ok(Math.hypot(cmd.moveX, cmd.moveZ) <= AI_PRESETS[id].moveSpeedScale + 1e-9);
        updatePlayerMovement(player, cmd.moveX, cmd.moveZ, dt);
        if (match.rallyCount === 1 && player === near && (cmd.moveX || cmd.moveZ)) moved = true;
        if (!cmd.wantHit) continue;
        assert.ok(evaluateHitWindow(player, shuttle, match).canHit);
        assert.ok(Math.abs(cmd.aimX) <= 0.85);
        if (match.phase === 'serve') {
          assert.equal(player, far);
          assert.equal(cmd.shotType, 'serve');
          assert.ok(now >= AI_PRESETS[id].reactionDelayMs && now < 1500);
        } else {
          assert.notEqual(cmd.shotType, 'serve');
          assert.notEqual(shuttle.lastHitter, player.side);
        }
        const hit = executeHit(shuttle, player, cmd.shotType, cmd.aimX, now, match);
        assert.ok(hit.ok, id);
        const landing = predictLandingPoint(shuttle);
        assert.ok(landing.inBounds && landing.crossesNet && landing.side === other.side);
      }
      const result = stepShuttle(shuttle, dt);
      assert.ok(!result.landed, `${id} 第 ${match.rallyCount} 拍未回球`);
    }
    assert.ok(moved && match.rallyCount >= 10, id);
    assert.equal(match.stats.longestRally, match.rallyCount);
    resetForServe(match, near, far, shuttle);
    server.reset();
    assert.ok(!server.update(dt, far, near, shuttle, match, 30000).wantHit);
  }
});

test('AI 根据对手位置选落点，放过出界来球，死球时不击球', t => {
  t.mock.method(Math, 'random', () => 0.4);
  const { near, far, match } = setup();
  match.phase = 'rally';
  const ai = createAIController('master');
  const incoming = shot('clear', { x: 0, y: 2.6, z: 4 }, 0.8);
  near.x = 2;
  near.z = 1;
  const dt = 1 / 120;
  let sent = false;
  for (let i = 0; i < 300 && incoming.inFlight; i++) {
    const cmd = ai.update(dt, far, near, incoming, match, i * dt * 1000);
    if (cmd.wantHit) {
      assert.ok(cmd.aimX < 0 && cmd.shotType === 'clear');
      sent = true;
      break;
    }
    updatePlayerMovement(far, cmd.moveX, cmd.moveZ, dt);
    stepShuttle(incoming, dt);
  }
  assert.ok(sent);
  const out = createShuttleState({
    pos: { x: far.x, y: 2, z: far.z }, vel: { x: 30, z: -10 },
    lastHitter: 'near', hitTime: 3500, inFlight: true,
  });
  assert.ok(!predictLandingPoint(out).inBounds);
  assert.ok(!ai.update(0.2, far, near, out, match, 3700).wantHit);
  match.phase = 'match_over';
  assert.ok(!ai.update(0.2, far, near, incoming, match, 3900).wantHit);
});
