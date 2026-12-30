import {
  PHYSICS, createShuttleState, evaluateHitWindow, predictLandingPoint, stepShuttle,
} from '../shared/physics.js';

export const AI_PRESETS = Object.freeze({
  rookie: {
    id: 'rookie', name: '新秀', desc: '反应较慢，偏爱高远球',
    moveSpeedScale: 0.64, reactionDelayMs: 320, errorRadius: 0.94,
    smashChance: 0.09, dropChance: 0.1, perfectChance: 0.05,
  },
  club: {
    id: 'club', name: '社团', desc: '稳健跑位，平抽结合劈吊',
    moveSpeedScale: 0.8, reactionDelayMs: 210, errorRadius: 0.6,
    smashChance: 0.25, dropChance: 0.2, perfectChance: 0.3,
  },
  provincial: {
    id: 'provincial', name: '省队', desc: '快速抢点，善用变线进攻',
    moveSpeedScale: 0.93, reactionDelayMs: 125, errorRadius: 0.32,
    smashChance: 0.45, dropChance: 0.24, perfectChance: 0.62,
  },
  master: {
    id: 'master', name: '宗师', desc: '预判落点，积极抢杀与弹反',
    moveSpeedScale: 1, reactionDelayMs: 65, errorRadius: 0.12,
    smashChance: 0.64, dropChance: 0.29, perfectChance: 0.9,
  },
});

const idle = () => ({ moveX: 0, moveZ: 0, wantHit: false, shotType: null, aimX: 0 });

// 字符串种子先用 FNV-1a 折叠为 32 位，每个控制器独立推进 mulberry32。
function seededRandom(seed) {
  let state = seed;
  if (typeof seed === 'string') {
    state = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) {
      state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
    }
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function approach(player, target, scale, dt) {
  const dx = target.x - player.x, dz = target.z - player.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.025) return idle();
  const factor = Math.min(scale / distance, 1 / (dt * PHYSICS.PLAYER_SPEED));
  return { ...idle(), moveX: dx * factor, moveZ: dz * factor };
}

// 每拍只预判一次。在落地前拦截，误差在整段移动中保持不变，避免逐帧抖动。
function planReturn(shuttle, player, preset, random) {
  const landing = predictLandingPoint(shuttle);
  if (!landing.inBounds || landing.side !== player.side) return null;
  const intercept = createShuttleState(shuttle);
  const delay = landing.time * (0.72 + preset.errorRadius * 0.09);
  stepShuttle(intercept, delay);
  const angle = random() * Math.PI * 2;
  const error = preset.errorRadius * Math.sqrt(random());
  // 快球留给引拍的时间短，预判偏晚会错过击球点。
  const timingError = shuttle.shotType === 'serve' ? 0
    : (2 * random() - 1) * preset.errorRadius * 0.28;
  return {
    x: intercept.pos.x + Math.cos(angle) * error,
    z: intercept.pos.z + Math.sin(angle) * error,
    delay: delay + timingError, perfect: random() < preset.perfectChance,
  };
}

function selectShot(preset, human, shuttle, hit, plan, random) {
  const deep = Math.abs(human.z) > 4.4;
  const atNet = Math.abs(human.z) < 2.2;
  if (hit.isParryWindow) return 'drive';
  if (atNet || shuttle.pos.y < 1.05) return 'clear';
  if (deep && random() < preset.dropChance * 2) return 'drop';
  if (shuttle.pos.y >= 1.85 && random() < preset.smashChance) {
    if (!hit.isPerfectWindow || plan.perfect) return 'smash';
  }
  if (random() < preset.dropChance) return 'drop';
  return random() < preset.moveSpeedScale ** 3 * 0.75 ? 'drive' : 'clear';
}

export function createAIController(difficultyId = 'club', options = {}) {
  let preset, phase, hitTime, lastHitter, elapsed, plan, startMs;
  let training = false;
  let random = Math.random;

  function reset() {
    phase = hitTime = lastHitter = startMs = null;
    plan = undefined;
    elapsed = 0;
  }

  function setDifficulty(id) {
    preset = Object.hasOwn(AI_PRESETS, id) ? AI_PRESETS[id] : AI_PRESETS.club;
    reset();
  }

  function setOptions(next = {}) {
    if (Object.hasOwn(next, 'mode')) training = next.mode === 'training_smash';
    // 每拍重置预判时不重播随机序列。显式传入 seed 可从头重赛。
    if (Object.hasOwn(next, 'seed')) {
      random = typeof next.seed === 'string' || Number.isFinite(next.seed) ? seededRandom(next.seed) : Math.random;
    }
    reset();
  }

  setDifficulty(difficultyId);
  setOptions(options);

  function update(dt, aiPlayer, humanPlayer, shuttle, matchState, nowMs) {
    if (phase !== matchState.phase || hitTime !== shuttle.hitTime || lastHitter !== shuttle.lastHitter) {
      reset();
      phase = matchState.phase;
      hitTime = shuttle.hitTime;
      lastHitter = shuttle.lastHitter;
      startMs = nowMs;
    }
    elapsed += dt;
    if (Number.isFinite(nowMs) && Number.isFinite(startMs)) {
      elapsed = Math.max(elapsed, (nowMs - startMs) / 1000);
    }
    const reaction = preset.reactionDelayMs / 1000;
    if (phase === 'serve' && matchState.server === aiPlayer.side) {
      return {
        ...idle(), wantHit: elapsed >= reaction + 0.43, shotType: 'serve',
        aimX: -Math.sign(aiPlayer.x) * 0.43,
      };
    }
    if (phase !== 'rally' || !shuttle.inFlight) return idle();
    if (shuttle.lastHitter === aiPlayer.side) {
      const base = { x: 0, z: aiPlayer.side === 'near' ? 3.4 : -3.4 };
      return approach(aiPlayer, base, preset.moveSpeedScale, dt);
    }
    if (elapsed < reaction) return idle();
    if (plan === undefined) {
      plan = planReturn(shuttle, aiPlayer, preset, random);
      if (plan) plan.delay += elapsed;
    }
    if (!plan) return idle();

    const hit = evaluateHitWindow(aiPlayer, shuttle, matchState);
    const advanced = !training && (preset.id === 'provincial' || preset.id === 'master');
    const special = advanced && hit.isNetKillWindow ? 'net_kill'
      : advanced && hit.isDiveSaveWindow ? 'dive_save' : null;
    const earlyAttack = training ? hit.isPerfectWindow : (hit.isPerfectWindow || hit.isParryWindow) && plan.perfect;
    if (!hit.canHit || (elapsed < plan.delay && !earlyAttack && !special)) {
      return approach(aiPlayer, plan, preset.moveSpeedScale, dt);
    }
    const shotType = training ? (random() < 0.85 ? 'smash' : 'drive')
      : special ?? selectShot(preset, humanPlayer, shuttle, hit, plan, random);
    const direction = Math.abs(humanPlayer.x) > 0.45 ? -Math.sign(humanPlayer.x)
      : random() < 0.5 ? -1 : 1;
    const width = (0.45 + 0.4 * random()) * preset.moveSpeedScale ** 2;
    return { ...idle(), wantHit: true, shotType, aimX: direction * width };
  }

  return { setDifficulty, getDifficulty: () => preset.id, setOptions, reset, update };
}
