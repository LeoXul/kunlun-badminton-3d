import {
  COURT,
  PHYSICS,
  SHOT_TYPES,
  createShuttleState,
  createPlayerState,
  createMatchState,
  resetForServe,
  stepShuttle,
  predictLandingPoint,
  evaluateHitWindow,
  executeHit,
  resolvePoint,
  applySoftMoveAssist,
  applyLoadoutToPlayer,
  updatePlayerStamina,
  canTriggerBurst,
  updatePlayerMovement
} from '../shared/physics.js';
import { AI_PRESETS, createAIController } from './ai.js';
import { createRenderer } from './renderer.js';
import { createControls } from './controls.js';
import { createAudio } from './audio.js';
import { createNetClient, getRoomFromUrl, buildRoomInviteUrl, getSpectateFromUrl, buildSpectateUrl } from './net.js';
import { createUI } from './ui.js';
import { CAMERA_MODES, COURT_THEMES, loadSettings, saveSettings } from './settings.js';
import { createReplayBuffer, createReplayController, shouldTriggerHighlight, speedMpsToKmh } from './replay.js';
import {
  TOURNAMENT_ROUNDS, getRankForPoints, getDailySeed, getCharacterById, getRacketById,
  getCombinedLoadoutStats, loadProfile, setLoadout, recordMatchResult
} from './profile.js';

const EMOTE_LABELS = { nice: '好球!', steady: '稳住!', again: '再来!', fire: '燃起来!' };
const TUTORIAL_STEPS = [
  { title: '走位移动', desc: '拖动摇杆、划屏或按 WASD，移动到接球位置。' },
  { title: '挥拍回球', desc: '按下击球键或划屏出拍，试试把球打过网。' },
  { title: '黄金重杀', desc: '抓住金光闪现的时机，按下重杀打出完美重杀！' }
];
const TUTORIAL_STEP_MS = 5000;

let settings = loadSettings();
let profile = loadProfile();

const canvas = document.getElementById('game-canvas');
const renderer = createRenderer(canvas);
const audio = createAudio();
const ui = createUI({
  onSettingsChange: updateSettings,
  onCycleCamera: cycleCameraMode,
  onCameraModeChange: setCameraMode,
  onToggleFullscreen: () => toggleGameFullscreen(),
  onToggleBgm: () => {
    audio.unlock();
    updateSettings({ bgmEnabled: settings.bgmEnabled === false });
  },
  onEmote: sendEmote,
  onReplayTutorial: () => {
    if (mode === 'idle') requestGameFullscreen();
    replayTutorial();
  },
  onSkipReplay: stopReplay,
  onSkipTutorial: finishTutorial,
  onLoadoutChange: selectLoadout,
  onStartTournament: () => { requestGameFullscreen(); startTournament(); },
  onStartTraining: () => { requestGameFullscreen(); startTraining(); },
  onStartDaily: () => { requestGameFullscreen(); startDailyChallenge(); },
  onNextTournamentRound: nextTournamentRound,
  onStartSingle: (difficulty) => { requestGameFullscreen(); startSinglePlayer(difficulty); },
  onCreateRoom: () => { requestGameFullscreen(); createOnlineRoom(); },
  onJoinRoom: (roomId) => { requestGameFullscreen(); joinOnlineRoom(roomId); },
  onSpectateRoom: (roomId) => { requestGameFullscreen(); spectateRoom(roomId); },
  onCopySpectateLink: copySpectateLink,
  onQuickMatch: () => { requestGameFullscreen(); startQuickMatch(); },
  onCancelMatch: () => cancelWaiting(),
  onRematch: () => rematch(),
  onBackHome: () => backHome(),
  onExit: () => backHome(),
  onToggleMute: () => {
    audio.unlock();
    audio.setMuted(!audio.isMuted());
    ui.setMuted(audio.isMuted());
  },
  onNicknameChange: (name) => { nickname = name; }
});
ui.setMuted(audio.isMuted());

let userExitedFullscreen = false;
let wasFullscreen = false;
let touchDetected = false;

function isGameFullscreen() {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement
  );
}

function swallowPromise(result) {
  if (result && typeof result.then === 'function') {
    result.then(undefined, () => {});
  }
}

function requestGameFullscreen({ manual = false } = {}) {
  if (typeof document === 'undefined') return false;
  if (!manual && userExitedFullscreen) return false;
  if (isGameFullscreen()) {
    if (manual) userExitedFullscreen = false;
    return true;
  }
  if (manual) userExitedFullscreen = false;
  const el = document.documentElement;
  if (!el) return false;
  try {
    if (typeof el.requestFullscreen === 'function') {
      try {
        swallowPromise(el.requestFullscreen({ navigationUI: 'hide' }));
      } catch (_) {
        swallowPromise(el.requestFullscreen());
      }
      return true;
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      swallowPromise(el.webkitRequestFullscreen());
      return true;
    }
    if (typeof el.mozRequestFullScreen === 'function') {
      swallowPromise(el.mozRequestFullScreen());
      return true;
    }
    if (typeof el.msRequestFullscreen === 'function') {
      swallowPromise(el.msRequestFullscreen());
      return true;
    }
  } catch (_) {
    return false;
  }
  return false;
}

function exitGameFullscreen() {
  userExitedFullscreen = true;
  if (typeof document === 'undefined' || !isGameFullscreen()) return true;
  try {
    if (typeof document.exitFullscreen === 'function') {
      swallowPromise(document.exitFullscreen());
      return true;
    }
    if (typeof document.webkitExitFullscreen === 'function') {
      swallowPromise(document.webkitExitFullscreen());
      return true;
    }
    if (typeof document.mozCancelFullScreen === 'function') {
      swallowPromise(document.mozCancelFullScreen());
      return true;
    }
    if (typeof document.msExitFullscreen === 'function') {
      swallowPromise(document.msExitFullscreen());
      return true;
    }
  } catch (_) {
    return false;
  }
  return false;
}

function toggleGameFullscreen() {
  return isGameFullscreen() ? exitGameFullscreen() : requestGameFullscreen({ manual: true });
}

function detectTouchDevice() {
  if (typeof window === 'undefined') return false;
  const coarse = Boolean(
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    window.matchMedia?.('(any-pointer: coarse)')?.matches
  );
  const maxTouch = typeof navigator !== 'undefined' && Number(navigator.maxTouchPoints) > 0;
  const hasTouchStart = 'ontouchstart' in window;
  const fineHover = Boolean(
    window.matchMedia?.('(pointer: fine) and (hover: hover)')?.matches
  );
  // Avoid false positives on non-touch desktop Chrome exposing ontouchstart with maxTouchPoints === 0
  const touchStartReliable = hasTouchStart && (
    typeof navigator?.maxTouchPoints !== 'number' ||
    navigator.maxTouchPoints > 0 ||
    !fineHover
  );
  return touchDetected || coarse || maxTouch || touchStartReliable;
}

function updateViewportState() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const w = Math.max(1, window.innerWidth || 390);
  const h = Math.max(1, window.innerHeight || 844);
  const isTouch = detectTouchDevice();
  const isWidePortrait = w < h && w >= 600;
  const body = document.body;
  if (body) {
    body.classList.toggle('is-touch', isTouch);
    body.classList.toggle('is-wide-portrait', isWidePortrait);
  }
  const rootStyle = document.documentElement?.style;
  if (!rootStyle) return;
  if (isWidePortrait) {
    rootStyle.setProperty('--portrait-scale', clamp(w / 485, 1.25, 2.25).toFixed(3));
    rootStyle.setProperty('--hud-scale', clamp(w / 520, 1.2, 1.92).toFixed(3));
    rootStyle.setProperty('--ctrl-scale', clamp(Math.min(w / 475, h / 900), 1.25, 2.1).toFixed(3));
  } else {
    rootStyle.removeProperty('--portrait-scale');
    rootStyle.removeProperty('--hud-scale');
    rootStyle.removeProperty('--ctrl-scale');
  }
}

function syncFullscreenState() {
  const active = isGameFullscreen();
  if (wasFullscreen && !active) userExitedFullscreen = true;
  if (active) userExitedFullscreen = false;
  wasFullscreen = active;
  ui.setFullscreenState?.(active);
  resize();
  requestAnimationFrame(resize);
  setTimeout(resize, 120);
}

let mode = 'idle';
let tournamentRound = null;
let daily = null;
let trainingDeadline = 0;
let trainingStreak = 0;
let bestTrainingStreak = 0;
let resultRecorded = false;
let difficulty = 'club';
let nickname = ui.getNickname();
let farName = '对手';
let roomId = '';
let myRole = 'p1';
let netConnected = false;
let pingMs = null;
let netClient = null;
let spectatorCount = 0;
let reconnecting = false;
let peerReconnecting = false;
let spectatorNearName = '';
const remoteTargets = { near: null, far: null };
let shuttleCorrection = null;

let matchState = createMatchState();
let nearPlayer = createPlayerState('near');
let farPlayer = createPlayerState('far');
let shuttle = createShuttleState();
let aiController = null;
let landing = null;
let hitWindow = evaluateHitWindow(nearPlayer, shuttle, matchState);
let bufferedShot = null;

let slowMoStart = -Infinity;
let singleTimeMs = 0;
let lastHitstopMs = 0;
let holdFrameUntil = 0;
let captureImpact = false;
let serveTimer = null;
let lastNetSound = 0;
let hudThrottle = 0;
let lastFrameTime = performance.now();
let accumulator = 0;
let matchStats = freshStats();
let emoteReplyTimer = null;
let tutorial = null;
let lastSqueakMs = -Infinity;
let lastFastMove = null;

const REPLAY_FPS = 60;
const REPLAY_HISTORY_SEC = 3;
const replayBuffer = createReplayBuffer({ fps: REPLAY_FPS, durationSec: REPLAY_HISTORY_SEC });
const replayCtrl = createReplayController(replayBuffer);
const replaySnapshot = { near: {}, far: {}, shuttle: {} };
const replaySwings = { near: null, far: null };
// 与 player_mesh 的动画时长一致。静止球员和联机对手的 swingTimer 不会逐帧更新。
const SWING_SECONDS = {
  jump_smash: 0.68, net_kill: 0.36, dive_save: 0.76, burst: 0.82,
  drive: 0.32, serve: 0.4, clear: 0.44
};
let replayAccumulator = 0;
let replayTime = 0;
let netVib = 0;
let lastWinningHit = null;
let lastReplayFrameTime = 0;
let afterReplay = null;

function isNetworkMatch() {
  return mode === 'online' || mode === 'spectator';
}

function canPlay() {
  return mode !== 'idle' && mode !== 'spectator' && !resultRecorded && !reconnecting && !peerReconnecting;
}

function resetInterpolation() {
  remoteTargets.near = remoteTargets.far = null;
  shuttleCorrection = null;
  accumulator = 0;
}

function receivePosition(data) {
  if (!isNetworkMatch() || resultRecorded) return;
  const src = data.player || data.pos || data;
  const vel = data.vel || src.vel;
  const side = mode === 'spectator' && (data.side ?? src.side) === 'near' ? 'near' : 'far';
  const previous = remoteTargets[side] || (side === 'near' ? nearPlayer : farPlayer);
  const vx = vel?.vx ?? vel?.x ?? src.vx ?? data.vx;
  const vz = vel?.vz ?? vel?.z ?? src.vz ?? data.vz;
  remoteTargets[side] = {
    x: Number.isFinite(src.x) ? src.x : previous.x,
    z: Number.isFinite(src.z) ? src.z : previous.z,
    vx: Number.isFinite(vx) ? vx : 0,
    vz: Number.isFinite(vz) ? vz : 0
  };
}

function smoothPlayer(player, alpha) {
  const target = remoteTargets[player.side];
  if (!target) return;
  player.x += (target.x - player.x) * alpha;
  player.z += (target.z - player.z) * alpha;
  player.vx += (target.vx - player.vx) * alpha;
  player.vz += (target.vz - player.vz) * alpha;
}

function renderProfile() {
  ui.renderProfile(profile, getRankForPoints(profile.rankPoints));
  ui.setLoadoutUI(profile.characterId, profile.racketId);
}

function applyLoadout() {
  const { characterId, racketId } = profile;
  applyLoadoutToPlayer(nearPlayer, getCombinedLoadoutStats(characterId, racketId));
  renderer.setPlayerColors('near', getCharacterById(characterId).primaryColor, getRacketById(racketId).accentColor);
}

function selectLoadout(characterId, racketId) {
  profile = setLoadout(characterId, racketId);
  renderProfile();
  applyLoadout();
  if (mode !== 'idle') syncBroadcastHud();
  return { ...profile };
}

function resetRally() {
  resetReplayHistory();
  // 物理层换发保留装备和能量；特训无局间休息，体力也连续计算。
  const nearStamina = nearPlayer.stamina;
  const farStamina = farPlayer.stamina;
  resetForServe(matchState, nearPlayer, farPlayer, shuttle);
  resetInterpolation();
  lastFastMove = null;
  if (tutorial?.step === 1) {
    tutorial.x = nearPlayer.x;
    tutorial.z = nearPlayer.z;
  }
  if (mode === 'training') {
    nearPlayer.stamina = nearStamina;
    farPlayer.stamina = farStamina;
  }
  bufferedShot = null;
  landing = null;
  syncBroadcastHud();
}

function freshStats() {
  return { smashes: 0, perfects: 0, parries: 0, longestRally: 0, rallyHistory: [], speedSamples: [] };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeDifficulty(id) {
  return AI_PRESETS && AI_PRESETS[id] ? id : 'club';
}

function clearServeTimer() {
  if (serveTimer !== null) {
    clearTimeout(serveTimer);
    serveTimer = null;
  }
}

function safeCall(fn, ...args) {
  if (typeof fn === 'function') {
    try { return fn(...args); } catch (_) { return undefined; }
  }
  return undefined;
}

function showEmote(side, key) {
  if (mode === 'idle' || resultRecorded || !Object.hasOwn(EMOTE_LABELS, key)) return;
  ui.showEmoteBubble?.(side, EMOTE_LABELS[key], renderer.projectPlayerHead?.(side));
  audio.playEmote?.();
}

function sendEmote(key) {
  if (!canPlay() || !Object.hasOwn(EMOTE_LABELS, key)) return;
  showEmote('near', key);
  if (mode === 'online') {
    safeCall(() => netClient?.sendEmote?.(key));
  } else if (aiController && Math.random() < 0.55) {
    clearTimeout(emoteReplyTimer);
    emoteReplyTimer = setTimeout(() => {
      const keys = Object.keys(EMOTE_LABELS);
      showEmote('far', keys[Math.floor(Math.random() * keys.length)]);
    }, 800);
  }
}

function receiveEmote(data) {
  if (!isNetworkMatch()) return;
  showEmote(data?.side || 'far', typeof data === 'string' ? data : data?.emote ?? data?.key);
}

function cancelTutorial() {
  if (!tutorial) return;
  clearTimeout(tutorial.timer);
  tutorial = null;
  ui.hideTutorial?.();
}

function finishTutorial() {
  if (!tutorial) return;
  cancelTutorial();
  updateSettings({ tutorialSeen: true });
}

function replayTutorial() {
  if (mode === 'spectator') return;
  if (mode === 'idle' || resultRecorded) {
    startSinglePlayer();
    if (tutorial) return;
  }
  startTutorial();
}

function startTutorial() {
  cancelTutorial();
  tutorial = { step: 1, start: performance.now(), x: nearPlayer.x, z: nearPlayer.z };
  updateTutorial();
}

// 使用真实时间，慢动作不延长引导。掉帧时按原定截止时间补进度。
function updateTutorial(hit = false) {
  if (!tutorial) return;
  const now = performance.now();
  const moved = Math.hypot(nearPlayer.x - tutorial.x, nearPlayer.z - tutorial.z) > 0.6;
  let completed = tutorial.step === 1 ? moved : hit;
  while (completed || now >= tutorial.start + TUTORIAL_STEP_MS) {
    if (tutorial.step === TUTORIAL_STEPS.length) return finishTutorial();
    clearTimeout(tutorial.timer);
    tutorial.timer = null;
    tutorial.step++;
    tutorial.start = Math.min(now, tutorial.start + TUTORIAL_STEP_MS);
    completed = false;
  }
  const elapsed = now - tutorial.start;
  if (!tutorial.timer) {
    tutorial.timer = setTimeout(() => {
      tutorial.timer = null;
      updateTutorial();
    }, TUTORIAL_STEP_MS - elapsed);
  }
  const { step } = tutorial;
  ui.showTutorial?.({
    step, total: TUTORIAL_STEPS.length, ...TUTORIAL_STEPS[step - 1],
    progress: (step - 1 + elapsed / TUTORIAL_STEP_MS) / TUTORIAL_STEPS.length
  });
}

function updateNetworkPause() {
  const paused = reconnecting || peerReconnecting;
  if (paused) {
    stopReplay();
    bufferedShot = null;
    clearServeTimer();
    ui.hideEmotePicker?.();
  } else {
    ui.setReconnectBanner?.('');
    if (matchState.phase === 'point_over' && serveTimer === null) scheduleNextServe();
  }
  controls.setVisible(canPlay());
}

function updatePing(ms, tier) {
  if (!Number.isFinite(ms)) return;
  pingMs = ms;
  if (!isNetworkMatch()) return;
  if (ui.setPing) ui.setPing?.(ms, tier);
  else ui.setLatency?.(ms);
}

function updateSpectators(count) {
  spectatorCount = count ?? 0;
  ui.setSpectatorMode?.(mode === 'spectator', spectatorCount);
  const emoteButton = document.getElementById('hud-emote-btn');
  if (emoteButton) emoteButton.disabled = mode === 'spectator';
}

function startSpectating(info) {
  roomId = info.roomId || roomId;
  myRole = 'spectator';
  spectatorNearName = info.nearName || info.p1Name || spectatorNearName || '近场选手';
  const rival = info.farName || info.p2Name || (mode === 'spectator' ? farName : '远场选手');
  startMatch({ mode: 'spectator', farName: rival });
  updateSpectators(info.spectatorCount ?? info.count ?? spectatorCount);
  applyAuthoritativeScore(info, true);
  if (!resultRecorded) ui.announce?.('已进入观战', 'serve');
}

function ensureNet() {
  if (netClient) return netClient;
  netClient = createNetClient({
    onConnected: () => {
      netConnected = true;
    },
    onDisconnected: () => {
      netConnected = false;
      pingMs = null;
      if (isNetworkMatch() && !resultRecorded) {
        backHome();
        ui.announce?.('连接已中断，请重新加入房间', 'warn', 2200);
      } else {
        ui.setWaitingStatus('连接已中断，请返回重试');
      }
    },
    onReconnecting: ({ attempt, remainingMs }) => {
      netConnected = false;
      pingMs = null;
      reconnecting = true;
      updateNetworkPause();
      const text = `网络中断，正在重连（第 ${attempt} 次，剩余 ${Math.ceil(remainingMs / 1000)} 秒）`;
      ui.setReconnectBanner?.(text);
      if (attempt === 1 || !ui.setReconnectBanner) ui.announce?.(text, 'warn', 2000);
    },
    onReconnected: (msg) => {
      netConnected = true;
      reconnecting = false;
      peerReconnecting = !!msg.peerReconnecting;
      myRole = msg.role || myRole;
      updateSpectators(msg.spectatorCount ?? spectatorCount);
      applyAuthoritativeScore(msg, true);
      updateNetworkPause();
      if (!peerReconnecting) ui.announce?.('连接已恢复，继续比赛', 'serve');
      else ui.setReconnectBanner?.('等待对手重新连接…');
    },
    onReconnectFailed: () => {
      netConnected = false;
      backHome();
      ui.announce?.('重连超时，请重新加入房间', 'warn', 2400);
    },
    onPeerReconnecting: () => {
      peerReconnecting = true;
      updateNetworkPause();
      ui.setReconnectBanner?.('对手掉线，等待重新连接…');
      ui.announce?.('对手正在重连，请稍候', 'warn', 2000);
    },
    onPeerReconnected: (msg) => {
      peerReconnecting = false;
      if (msg.score || msg.phase) applyAuthoritativeScore(msg, true);
      updateNetworkPause();
      if (!reconnecting) ui.announce?.('对手已重新连接', 'serve');
    },
    onSpectateJoined: startSpectating,
    onSpectatorCount: updateSpectators,
    onRematchRequested: () => {
      if (mode === 'online') ui.setRematchHint?.('对手已准备再来一局，点击即可开赛！');
    },
    onRoomCreated: (data) => {
      const code = typeof data === 'string'
        ? data
        : (data && (data.roomId || data.code || data.id)) || '';
      roomId = String(code).toUpperCase();
      ui.showWaiting({
        roomId,
        inviteUrl: roomId ? buildRoomInviteUrl(roomId) : '',
        mode: 'room'
      });
    },
    onMatchStart: (data) => {
      if (mode === 'spectator' || data?.role === 'spectator') return startSpectating(data);
      const info = data && typeof data === 'object' ? data : {};
      if (info.roomId) roomId = String(info.roomId).toUpperCase();
      if (info.role) myRole = info.role;
      spectatorCount = info.spectatorCount ?? spectatorCount;
      const rival = info.opponentName || info.rivalName || info.peerName || '线上对手';
      startMatch({ mode: 'online', difficulty: 'club', farName: rival, resetScore: true });
      ui.announce?.('比赛开始', 'serve');
      applyAuthoritativeScore(info, true);
    },
    onMatchAI: (data) => {
      const info = data && typeof data === 'object' ? data : {};
      const diff = normalizeDifficulty(info.difficulty || info.level);
      const aiName = info.name || info.nickname || (AI_PRESETS[diff] && AI_PRESETS[diff].name) || 'AI 对手';
      startMatch({ mode: 'single', difficulty: diff, farName: `${aiName} (AI)`, resetScore: true });
      ui.announce('已匹配 AI 对手', 'serve');
    },
    onPeerPos: receivePosition,
    onPeerHit: (data) => {
      if (!isNetworkMatch() || resultRecorded) return;
      if (replayCtrl.isActive()) stopReplay();
      const hit = data.hit || data;
      const side = mode === 'spectator' && (data.side ?? hit.side) === 'near' ? 'near' : 'far';
      applyRemoteHit(hit, side);
    },
    onEmote: receiveEmote,
    onScoreUpdate: (data) => applyAuthoritativeScore(data),
    onPeerLeft: () => {
      if (!isNetworkMatch()) return;
      backHome();
      ui.announce?.('对局已结束，选手已离开房间', 'warn', 2000);
    },
    onPing: updatePing,
    onError: (message) => {
      const text = typeof message === 'string' ? message : (message && message.message) || '联机出错';
      ui.announce?.(text, 'warn', 1600);
      ui.setWaitingStatus(text);
    }
  });
  return netClient;
}

function withNet(action, waitingInfo) {
  if (!netClient) ensureNet();
  if (waitingInfo) ui.showWaiting(waitingInfo);
  action();
}

// 物理和旧版联机包使用数值质量，渲染层使用特效标签。
function effectQuality(shotType, quality) {
  if (shotType === 'burst') return 'burst';
  if (quality >= 1.15) return 'parry';
  if (shotType === 'smash' && quality >= 0.98) return 'perfect';
  return quality;
}

function resetReplayHistory() {
  replayBuffer.reset();
  replayTime = replayAccumulator = netVib = 0;
  lastWinningHit = null;
  replaySwings.near = replaySwings.far = null;
}

function recordReplayHit(side, shotType, quality, actionType, pos, speedMps) {
  const isBladeBurst = quality === 'burst' || shotType === 'burst';
  const isParry = quality === 'parry';
  const isDiveSave = actionType === 'dive_save' || shotType === 'dive_save';
  const isNetKill = actionType === 'net_kill' || shotType === 'net_kill';
  const shot = isBladeBurst ? 'blade_burst' : isDiveSave ? 'dive_save' : isNetKill ? 'net_kill' : shotType;
  const action = isParry ? 'dive_save' : actionType === 'normal' ? shotType : actionType;
  replaySwings[side] = { action, start: replayTime, duration: SWING_SECONDS[action] ?? 0.38 };
  lastWinningHit = {
    type: 'hit', side, shotType: shot, quality: isBladeBurst ? 'blade_burst' : quality,
    pos: { ...pos }, speedMps, speedKmh: speedMpsToKmh(speedMps, isParry ? 'parry' : shot),
    isParry, isBladeBurst, isDiveSave, isNetKill
  };
  // 直接采样触拍瞬间，保留首个物理步衰减前的速度和位置。
  pushReplayFrame(lastWinningHit);
}

function samplePlayer(out, player) {
  const swing = replaySwings[player.side];
  const progress = swing ? (replayTime - swing.start) / swing.duration : 1;
  out.x = player.x;
  out.z = player.z;
  out.vx = player.vx;
  out.vz = player.vz;
  out.facing = player.facing;
  out.action = progress < 1 ? swing.action : Math.hypot(player.vx, player.vz) > 0.1 ? 'run' : 'idle';
  out.swingProgress = progress < 1 ? progress : 0;
  out.stamina = player.stamina;
  out.energy = player.energy;
}

function pushReplayFrame(event = null) {
  replayAccumulator = 0;
  replaySnapshot.t = replayTime;
  samplePlayer(replaySnapshot.near, nearPlayer);
  samplePlayer(replaySnapshot.far, farPlayer);
  const ball = replaySnapshot.shuttle;
  ball.x = shuttle.pos.x;
  ball.y = shuttle.pos.y;
  ball.z = shuttle.pos.z;
  ball.vx = shuttle.vel.x;
  ball.vy = shuttle.vel.y;
  ball.vz = shuttle.vel.z;
  ball.active = true;
  ball.inPlay = shuttle.inFlight;
  ball.shotType = lastWinningHit?.shotType ?? shuttle.shotType;
  ball.quality = lastWinningHit?.quality ?? shuttle.quality;
  replaySnapshot.netVib = netVib;
  replaySnapshot.event = event;
  replayBuffer.pushFrame(replaySnapshot);
}

function showReplay() {
  const { highlight, slowScale } = replayCtrl.getInfo();
  lastReplayFrameTime = performance.now();
  bufferedShot = null;
  captureImpact = false;
  holdFrameUntil = 0;
  ui.showReplayOverlay({ ...highlight, slowScale });
}

function triggerReplayDemo() {
  if (replayCtrl.isActive()) return true;
  if (!replayCtrl.startDemo({ near: nearPlayer, far: farPlayer, shuttle })) return false;
  showReplay();
  return true;
}

function stopReplay(resume = true) {
  replayCtrl.stop();
  ui.hideReplayOverlay();
  const next = afterReplay;
  afterReplay = null;
  if (resume) next?.();
}

function renderReplay(now) {
  // 用真实时间控制回放长度，避免低帧率时物理步长上限拖延下一次发球。
  const dt = Math.max(0, (now - lastReplayFrameTime) / 1000);
  lastReplayFrameTime = Math.max(now, lastReplayFrameTime);
  const replay = replayCtrl.step(dt);
  const event = replay?.newlyTriggeredEvent;
  if (event) {
    // 只重放表现，避免 showHit 再次写入统计、教程和回放缓冲区。
    const shot = event.shotType === 'blade_burst' ? 'burst' : event.shotType;
    const quality = event.quality === 'blade_burst' ? 'burst' : event.quality;
    renderer.triggerPlayerSwing?.(event.side, shot, quality);
    renderer.triggerHitEffect(event.pos ?? event.hitPos ?? replay.highlight.hitPos, shot, quality);
  }
  if (!replay?.active || replay.finished) {
    stopReplay();
    return false;
  }
  const { near, far, shuttle: ball, netVib } = replay.frame;
  renderer.render({
    nearPlayer: { ...near, side: 'near' },
    farPlayer: { ...far, side: 'far' },
    shuttle: {
      pos: { x: ball.x, y: ball.y, z: ball.z }, vel: { x: ball.vx, y: ball.vy, z: ball.vz },
      inFlight: ball.inPlay, shotType: ball.shotType === 'blade_burst' ? 'burst' : ball.shotType,
      quality: ball.quality === 'blade_burst' ? 'burst' : ball.quality,
      speed: Math.hypot(ball.vx, ball.vy, ball.vz)
    },
    netVib, matchState, landing: null, hitWindow: null, replay, dt: dt * replay.slowScale
  });
  return true;
}

// 旧物理模块和旧回放没有 actionType，仅按击球位置推断表现，不改弹道。
function hitAction(player, shotType, quality, pos) {
  if (quality === 'burst' || shotType === 'burst') return 'burst';
  if (shotType === 'net_kill' || shotType === 'dive_save' || shotType === 'jump_smash') return shotType;
  if (shotType === 'smash' && Math.abs(pos.z) <= COURT.SHORT_SERVICE_LINE && pos.y > COURT.NET_HEIGHT_POST) return 'net_kill';
  if (shotType === 'clear' && pos.y < 1.1 && Math.hypot(pos.x - player.x, pos.z - player.z) > 1.05) return 'dive_save';
  return shotType === 'smash' && pos.y >= 2.1 ? 'jump_smash' : 'normal';
}

function showHit(player, shotType, quality, pos, actionType = hitAction(player, shotType, quality, pos)) {
  const q = actionType === 'burst' ? 'burst' : effectQuality(shotType, quality);
  // 发球、双方回击和联机同步均在首个物理步衰减之前采样。
  const { x, y, z } = shuttle.vel;
  const speed = Math.hypot(x, y, z);
  recordReplayHit(player.side, shotType, q, actionType, pos, speed);
  if (Number.isFinite(speed)) {
    matchStats.speedSamples.push(speed * 3.6);
    const radarShot = (q === 'burst' || shotType === 'burst' || actionType === 'burst')
      ? 'blade_burst'
      : q === 'parry'
        ? 'parry'
        : (actionType === 'net_kill' || shotType === 'net_kill')
          ? 'net_kill'
          : (actionType === 'dive_save' || shotType === 'dive_save')
            ? 'dive_save'
            : (shotType || 'clear');
    const radarQuality = typeof q === 'string'
      ? q
      : (q >= 1.15 ? 'parry' : q >= 0.98 ? 'perfect' : q >= 0.72 ? 'good' : 'late');
    const speedKmh = lastWinningHit?.speedKmh ?? speedMpsToKmh(speed, radarShot);
    if (Number.isFinite(speedKmh) && speedKmh > 0) {
      ui.showSpeedRadar?.(speedKmh, radarShot, radarQuality);
    }
    if (shotType === 'smash' || q === 'burst' || (shotType === 'drive' && speed >= 35)) {
      audio.playWhoosh?.(clamp(speed / 80, 0, 1));
    }
  }
  if (player.side === 'near' && tutorial) updateTutorial(true);
  const poseHint = actionType === 'burst' ? 'jump_smash' : actionType === 'normal' ? undefined : actionType;
  const sound = actionType === 'jump_smash' ? 'smash' : actionType === 'normal' ? shotType : actionType;
  audio.playHit?.(sound, quality);
  if (q === 'burst' || (aiController && (q === 'perfect' || q === 'parry'))) {
    slowMoStart = performance.now();
  }
  renderer.triggerPlayerSwing?.(player.side, shotType, q, poseHint);
  renderer.triggerHitEffect(pos, shotType, q);
  if (actionType === 'net_kill') {
    renderer.triggerNetKillEffect?.(pos);
    ui.showHitFeedback?.('网前扑杀!', 'net_kill');
  } else if (actionType === 'dive_save' || actionType === 'jump_smash') {
    renderer.triggerDiveDust?.({ x: player.x, y: 0, z: player.z });
    if (actionType === 'dive_save') ui.showHitFeedback?.('鱼跃救球!', 'dive_save');
    else {
      lastHitstopMs = 45;
      captureImpact = true;
    }
  } else if (actionType === 'burst') {
    renderer.triggerBurstActivation?.(player.side, pos);
    renderer.triggerShake(1.25, 0.35);
    ui.showHitFeedback?.('羽刃必杀!', 'burst');
    controls.triggerHaptic?.('perfect');
  }
  return actionType;
}

function toCssColor(color, fallback) {
  if (typeof color === 'string' && color.trim()) return color;
  if (typeof color === 'number' && Number.isFinite(color)) {
    return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
  }
  return fallback;
}

function isMatchPoint() {
  if (mode === 'training' || matchState.phase === 'match_over') return false;
  const { score: { near, far }, winScore, maxScore } = matchState;
  const lead = Math.max(near, far);
  return lead >= maxScore - 1 || (lead >= winScore - 1 && near !== far);
}

function isGamePoint() {
  if (mode === 'training' || matchState.phase === 'match_over') return false;
  const { score: { near, far }, winScore, maxScore } = matchState;
  const lead = Math.max(near, far);
  return lead >= maxScore - 1 || (lead >= winScore - 1 && near !== far);
}

function syncBroadcastHud() {
  const nearColor = toCssColor(getCharacterById(profile.characterId)?.primaryColor, '#3df0a6');
  const farColor = toCssColor(tournamentRound?.opponentColor ?? 0xe11d48, '#ffb830');
  const activeMatch = mode !== 'idle' && matchState.phase !== 'match_over';
  ui.updateBroadcastState?.({
    serverSide: activeMatch ? matchState.server : null,
    isMatchPoint: activeMatch ? isMatchPoint() : false,
    isGamePoint: activeMatch ? isGamePoint() : false,
    nearColor,
    farColor
  });
}

function recordPoint(scorer, wasMatchPoint) {
  matchStats.rallyHistory.push(matchState.rallyCount);
  const perfectWinner = scorer === shuttle.lastHitter && shuttle.shotType === 'smash'
    && effectQuality(shuttle.shotType, shuttle.quality) === 'perfect';
  if (matchState.rallyCount >= 6 || perfectWinner) audio.playCrowdCheer?.(0.9);
  const big = shuttle.shotType === 'smash' || shuttle.quality === 'burst' || shuttle.quality === 'perfect' ||
    wasMatchPoint || isMatchPoint() || matchState.phase === 'match_over';
  renderer.triggerAudienceCheer?.(big ? 1.2 : 0.7);
  if (mode !== 'training' && settings.autoReplay && lastWinningHit) {
    const highlight = shouldTriggerHighlight(lastWinningHit);
    if (highlight) {
      const options = isNetworkMatch()
        ? { durationSec: 1.3, slowScale: 0.45 }
        : { durationSec: 2.2, slowScale: 0.35 };
      // 鱼跃挑球的飞行时间可能超过默认的 1.6 秒，需向前找到实际触拍帧。
      if (replayCtrl.start(highlight, { ...options, lookbackSec: REPLAY_HISTORY_SEC })) showReplay();
    }
  }
}

function applyAuthoritativeScore(data, initial = false) {
  if (!isNetworkMatch() || resultRecorded) return;
  const previousTotal = matchState.score.near + matchState.score.far;
  const wasMatchPoint = isMatchPoint();
  if (data.score) {
    if (typeof data.score.near === 'number') matchState.score.near = data.score.near;
    if (typeof data.score.far === 'number') matchState.score.far = data.score.far;
  }
  if (data.server) matchState.server = data.server;
  if (data.winner !== undefined) matchState.winner = data.winner;
  if (data.matchOver) matchState.phase = 'match_over';
  else if (data.phase) matchState.phase = data.phase;
  if (initial && matchState.phase === 'serve') resetRally();
  if (matchState.phase === 'point_over' || matchState.phase === 'match_over') {
    shuttle.inFlight = false;
    shuttleCorrection = null;
    bufferedShot = null;
  }
  if (data.rallyCount !== undefined) matchState.rallyCount = data.rallyCount;
  // 本地已判分时，服务端确认同一分不再欢呼。
  const newPoint = matchState.score.near + matchState.score.far > previousTotal;
  if (!initial && newPoint) {
    recordPoint(data.scorer || matchState.server, wasMatchPoint);
  }
  if ((initial || newPoint) && matchState.phase === 'point_over') scheduleNextServe();
  if ((initial || newPoint) && matchState.phase === 'serve' && isMatchPoint()) {
    audio.playMatchPointHeartbeat?.();
  }
  ui.updateHUD({ score: matchState.score, server: matchState.server, rallyCount: matchState.rallyCount });
  syncBroadcastHud();
  if (matchState.phase === 'match_over') {
    audio.playWhistle();
    finishMatch();
  }
}

function applyRemoteHit(hit, side) {
  if (!hit || matchState.phase === 'match_over') return;
  const player = side === 'near' ? nearPlayer : farPlayer;
  const previous = { ...shuttle.pos };
  if (matchState.phase === 'point_over' && (hit.isServe || hit.shotType === 'serve')) {
    clearServeTimer();
    resetRally();
  }
  const before = matchState.rallyCount;
  let actionType = hit.actionType;
  const shotType = actionType === 'burst' || hit.quality === 'burst' ? 'burst' : hit.shotType || 'drive';
  const quality = hit.quality ?? (hit.isParry ? 1.2 : hit.isPerfect ? 1 : 0.6);
  const q = hit.isParry ? 'parry' : hit.isPerfect ? 'perfect' : effectQuality(shotType, quality);
  const pos = hit.pos || null;
  const { vx, vy, vz, x, y, z } = hit.vel || {};
  const vel = { x: vx ?? x, y: vy ?? y, z: vz ?? z };
  if (pos && ![pos.x, pos.y, pos.z].every(Number.isFinite)) return;
  if ([vel.x, vel.y, vel.z].every(Number.isFinite)) {
    if (pos) shuttle.pos = { ...pos };
    shuttle.vel = vel;
    shuttle.inFlight = true;
    shuttle.lastHitter = side;
    shuttle.shotType = shotType;
    shuttle.quality = quality;
    shuttle.hitTime = performance.now();
    shuttle.speed = Math.hypot(vel.x, vel.y, vel.z);
    shuttle.touchedNet = false;
  } else {
    const res = safeCall(() => executeHit(shuttle, player, shotType, hit.aimX, performance.now(), matchState));
    if (!res || res.ok === false) return;
    actionType ??= res.actionType;
  }
  clearServeTimer();
  matchState.phase = 'rally';
  if (matchState.rallyCount === before) matchState.rallyCount += 1;
  matchStats.longestRally = Math.max(matchStats.longestRally, matchState.rallyCount);
  matchState.stats.longestRally = Math.max(matchState.stats.longestRally || 0, matchState.rallyCount);

  const isParry = q === 'parry';
  const isPerfect = q === 'perfect';
  lastHitstopMs = isParry ? 90 : isPerfect ? 75 : 0;
  showHit(player, shotType, q, pos || shuttle.pos, actionType);
  if (isParry) renderer.triggerShake(0.7, 0.25);
  else if (isPerfect) renderer.triggerShake(0.85, 0.3);
  if (isParry) ui.announce?.('极限弹反!', 'parry');
  else if (isPerfect) ui.announce?.('完美重杀!', 'perfect');

  // 共用正常飞行的固定步长、触网和落地判定。仅在绘制时消除位置修正造成的跳变。
  const halfRtt = Math.min(0.08, Math.max(0, (netClient.getPingMs?.() || 0) / 2000));
  accumulator = 0;
  advanceShuttle(halfRtt, performance.now());
  const origin = hit.isServe || before === 0 ? (pos || previous) : previous;
  shuttleCorrection = shuttle.inFlight ? {
    x: origin.x - shuttle.pos.x, y: origin.y - shuttle.pos.y, z: origin.z - shuttle.pos.z, age: 0
  } : null;
}

function startMatch({ mode: newMode, difficulty: diff = 'club', farName: rival = '对手', resetScore = true, round = null, challenge = null } = {}) {
  stopReplay(false);
  resetReplayHistory();
  clearServeTimer();
  clearTimeout(emoteReplyTimer);
  cancelTutorial();
  lastFastMove = null;
  lastSqueakMs = -Infinity;
  bufferedShot = null;
  mode = newMode;
  resetInterpolation();
  reconnecting = peerReconnecting = false;
  ui.setReconnectBanner?.('');
  ui.setRematchHint?.('');
  if (mode !== 'spectator') updateSpectators(mode === 'online' ? spectatorCount : 0);
  tournamentRound = round;
  daily = challenge;
  resultRecorded = false;
  trainingStreak = bestTrainingStreak = 0;
  trainingDeadline = mode === 'training' ? performance.now() + 60000 : 0;
  if (!isNetworkMatch()) roomId = '';
  difficulty = normalizeDifficulty(diff);
  farName = rival;
  const base = resetScore ? createMatchState() : matchState;
  matchState = base;
  nearPlayer = createPlayerState('near');
  farPlayer = createPlayerState('far');
  shuttle = createShuttleState();
  if (mode === 'training') matchState.server = 'far';
  resetForServe(matchState, nearPlayer, farPlayer, shuttle);
  applyLoadout();
  renderer.setPlayerColors('far', round?.opponentColor ?? 0xe11d48, 0xf8fafc);
  landing = null;
  hitWindow = evaluateHitWindow(nearPlayer, shuttle, matchState);
  matchStats = freshStats();
  slowMoStart = -Infinity;
  holdFrameUntil = 0;
  captureImpact = false;
  singleTimeMs = performance.now();
  lastHitstopMs = 0;
  aiController = isNetworkMatch() ? null : createAIController(difficulty, {
    mode: mode === 'training' ? 'training_smash' : 'standard', seed: daily?.seed
  });

  ui.showMatch({ nearName: mode === 'spectator' ? spectatorNearName : nickname, farName, isOnline: isNetworkMatch() });
  if (isNetworkMatch()) updatePing(netClient.getPingMs?.());
  if (mode === 'spectator') ui.updateBars?.(nearPlayer.stamina, nearPlayer.energy, '', farPlayer.stamina);
  ui.updateHUD({ score: matchState.score, server: matchState.server, rallyCount: 0 });
  syncBroadcastHud();
  controls.setVisible(canPlay());
  audio.unlock();
  audio.startBgm?.();
  audio.playWhistle();
  if (mode === 'single' && !settings.tutorialSeen) startTutorial();
}

function startSinglePlayer(diffId) {
  startMatch({ mode: 'single', difficulty: diffId || ui.getDifficulty(), farName: 'AI 对手', resetScore: true });
  const label = AI_PRESETS[difficulty] ? AI_PRESETS[difficulty].name : 'AI';
  ui.announce(`${label} 开战`, 'serve');
  return getState();
}

function startTournamentRound(round) {
  startMatch({ mode: 'tournament', difficulty: round.difficulty, farName: round.opponentName, round });
  ui.announce(`锦标赛 · ${round.name}`, 'serve');
  return getState();
}

function startTournament() {
  return startTournamentRound(TOURNAMENT_ROUNDS[0]);
}

function nextTournamentRound() {
  if (mode !== 'tournament' || !resultRecorded || matchState.winner !== 'near') return;
  const next = TOURNAMENT_ROUNDS[tournamentRound.index + 1];
  if (next) return startTournamentRound(next);
}

function startTraining() {
  startMatch({ mode: 'training', difficulty: 'provincial', farName: '接杀教练' });
  ui.announce('接杀特训 · 60 秒', 'serve');
  return getState();
}

function startDailyChallenge() {
  startMatch({ mode: 'daily', difficulty: 'provincial', farName: '每日挑战者', challenge: getDailySeed() });
  ui.announce(`每日挑战 · ${daily.dateKey}`, 'serve');
  return getState();
}

function modeBadge(now) {
  if (mode === 'spectator' && !ui.setSpectatorMode) return `观战 · ${spectatorCount} 人`;
  if (mode === 'tournament') return `锦标赛·${tournamentRound.name}`;
  if (mode === 'daily') return `每日挑战 · ${daily.dateKey}`;
  if (mode === 'training') {
    const seconds = Math.max(0, Math.ceil((trainingDeadline - now) / 1000));
    return `接杀特训 ${seconds}s · ${trainingStreak} 连击`;
  }
  return '';
}

function finishMatch() {
  if (resultRecorded) return;
  resultRecorded = true;
  clearServeTimer();
  clearTimeout(emoteReplyTimer);
  cancelTutorial();
  controls.setVisible(false);
  if (mode === 'spectator') {
    const winner = matchState.winner === 'near' ? spectatorNearName : farName;
    ui.announce?.(`${winner} 获胜`, 'point', 2500);
    return;
  }
  const won = matchState.winner === 'near';
  const tournamentWon = won && tournamentRound?.index === TOURNAMENT_ROUNDS.length - 1;
  const showNextRound = mode === 'tournament' && won && !tournamentWon;
  const summary = getMatchStats();
  profile = recordMatchResult({
    mode, won, perfects: summary.nearPerfects, parries: summary.nearParries,
    longestRally: summary.longestRally, tournamentWon,
    trainingStreak: bestTrainingStreak, dailyDateKey: daily?.dateKey
  });
  renderProfile();
  if (won) audio.playCheer();
  let extraText = `${getRankForPoints(profile.rankPoints).name} · ${profile.rankPoints} 分`;
  if (tournamentWon) extraText = `🏆 锦标赛冠军 · ${extraText}`;
  else if (showNextRound) extraText = `${tournamentRound.name} 胜利 · ${extraText}`;
  else if (mode === 'daily') extraText = `${modeBadge()} ${won ? '已通关' : '未通关'} · ${extraText}`;
  else if (mode === 'training') extraText = `接杀特训 · 最高连击 ${bestTrainingStreak} · 生涯最佳 ${profile.bestTrainingStreak}`;
  const { avgSpeedKmh, maxSpeedKmh, rallyHistory } = summary;
  const showResult = () => ui.showResult({
    won, score: matchState.score, stats: summary, extraText, showNextRound,
    avgSpeedKmh, maxSpeedKmh, rallyHistory
  });
  if (replayCtrl.isActive()) afterReplay = showResult;
  else showResult();
}

function createOnlineRoom() {
  withNet(() => {
    safeCall(() => netClient.createRoom(nickname));
  }, { mode: 'room', status: '正在创建好友房…' });
}

function joinOnlineRoom(code) {
  const clean = ui.normalizeRoom(code);
  if (!clean) { ui.announce('请输入房间号', 'warn'); return; }
  withNet(() => {
    safeCall(() => netClient.joinRoom(clean, nickname));
  }, { mode: 'room', status: `正在加入房间 ${clean}…` });
}

function spectateRoom(code) {
  const clean = ui.normalizeRoom(code);
  if (!clean) return ui.announce?.('请输入房间号', 'warn');
  nickname = ui.getNickname();
  withNet(() => netClient.spectateRoom(clean, nickname),
    { mode: 'room', status: `正在进入房间 ${clean} 观战…` });
}

async function copySpectateLink() {
  if (!roomId) return ui.announce?.('请先进入房间', 'warn');
  const url = buildSpectateUrl(roomId);
  try {
    await navigator.clipboard.writeText(url);
    ui.announce?.('观战链接已复制', 'serve');
  } catch {
    window.prompt?.('请复制观战链接', url);
  }
}

function startQuickMatch() {
  withNet(() => {
    safeCall(() => netClient.quickMatch(nickname));
  }, { mode: 'match', status: '寻找在线选手，8 秒未匹配将自动匹配 AI…' });
}

function cancelWaiting() {
  netClient?.cancelMatch();
  backHome();
}

function backHome() {
  stopReplay(false);
  resetReplayHistory();
  clearServeTimer();
  clearTimeout(emoteReplyTimer);
  cancelTutorial();
  audio.stopBgm?.();
  if (netClient) safeCall(() => netClient.leaveRoom());
  if (reconnecting) netConnected = false;
  reconnecting = peerReconnecting = false;
  roomId = spectatorNearName = '';
  myRole = 'p1';
  resetInterpolation();
  bufferedShot = null;
  mode = 'idle';
  updateSpectators(0);
  ui.setReconnectBanner?.('');
  ui.setRematchHint?.('');
  aiController = tournamentRound = daily = null;
  slowMoStart = -Infinity;
  controls.setVisible(false);
  ui.showHome();
  syncBroadcastHud();
}

function rematch() {
  if (mode === 'spectator') return;
  if (mode === 'tournament') return startTournament();
  if (mode === 'training') return startTraining();
  if (mode === 'daily') return startDailyChallenge();
  if (mode === 'online') {
    const sent = netConnected && netClient?.requestRematch();
    ui.setRematchHint?.(sent ? '已准备，等待对手再来一局…' : '连接已断开，请重新加入房间');
    return;
  }
  startSinglePlayer(difficulty);
}

function playerHitFeedback(hit) {
  ui.showHitFeedback?.(hit.timingLabel, hit.quality);
  const quality = effectQuality(hit.shotType, hit.quality);
  controls.triggerHaptic?.(quality === 'perfect' ? 'perfect'
    : quality === 'parry' ? 'parry' : hit.shotType === 'smash' ? 'smash' : 'light');
}

// 玩家击球 / 发球
function doServe() {
  if (replayCtrl.isActive() || !canPlay() || matchState.phase !== 'serve') return null;
  audio.unlock();
  if (matchState.server !== 'near') {
    ui.announce('等待对手发球', 'warn', 800);
    return null;
  }
  clearServeTimer();
  const beforeRally = matchState.rallyCount;
  const res = executeHit(shuttle, nearPlayer, 'serve', 0, performance.now(), matchState);
  if (!res || res.ok === false) return res || null;
  matchState.phase = 'rally';
  if (matchState.rallyCount === beforeRally) matchState.rallyCount = 1;
  showHit(nearPlayer, 'serve', res.quality ?? 0.6, res.pos || shuttle.pos, res.actionType);
  playerHitFeedback(res);
  ui.announce('发球', 'serve', 780);
  if (mode === 'online' && netClient) safeCall(() => netClient.sendHit({ ...res, shotType: 'serve', isServe: true }));
  return res;
}

function attemptPlayerShot(shotType, aimX, force = false) {
  if (replayCtrl.isActive() || !canPlay() || matchState.phase === 'match_over') return null;
  audio.unlock();
  if (matchState.phase === 'serve') {
    return doServe();
  }
  if (matchState.phase !== 'rally') return null;

  const hw = evaluateHitWindow(nearPlayer, shuttle, matchState);
  if (!force && !hw.canHit) {
    bufferedShot = { shotType, expiresAt: performance.now() + 180 };
    return null;
  }
  if (!force && shuttle.inFlight === false) return null;

  const effectiveShot = shotType === 'burst' && !canTriggerBurst(nearPlayer)
    ? 'smash' : shotType || hw.recommendedShot || 'drive';
  const beforeStats = { ...matchState.stats };
  const beforeRally = matchState.rallyCount;
  const res = executeHit(shuttle, nearPlayer, effectiveShot, aimX, performance.now(), matchState);
  if (!res || res.ok === false) return res || null;

  shuttleCorrection = null;
  bufferedShot = null;
  if (mode === 'training') {
    trainingStreak++;
    bestTrainingStreak = Math.max(bestTrainingStreak, trainingStreak);
  }
  const q = res.quality ?? 0.5;
  const effect = effectQuality(res.shotType || effectiveShot, q);
  const isParry = effect === 'parry';
  const isPerfect = effect === 'perfect';

  if (matchState.rallyCount === beforeRally) matchState.rallyCount += 1;
  matchStats.longestRally = Math.max(matchStats.longestRally, matchState.rallyCount);

  if (effectiveShot === 'smash' && matchState.stats.nearSmashes === beforeStats.nearSmashes) {
    matchState.stats.nearSmashes += 1;
    matchStats.smashes += 1;
  }
  if (isPerfect && matchState.stats.nearPerfects === beforeStats.nearPerfects) {
    matchState.stats.nearPerfects += 1;
    matchStats.perfects += 1;
  }
  if (isParry && matchState.stats.nearParries === beforeStats.nearParries) {
    matchState.stats.nearParries += 1;
    matchStats.parries += 1;
  }
  matchState.stats.longestRally = Math.max(matchState.stats.longestRally || 0, matchState.rallyCount);

  lastHitstopMs = isParry ? 90 : isPerfect ? 75 : 0;
  const actualShot = res.shotType || effectiveShot;
  const actionType = showHit(nearPlayer, actualShot, q, res.pos || shuttle.pos, res.actionType);
  if (actionType === 'normal' || actionType === 'jump_smash') playerHitFeedback(res);
  if (isParry) renderer.triggerShake(0.72, 0.24);
  else if (isPerfect) renderer.triggerShake(0.95, 0.3);
  else if (effectiveShot === 'smash') renderer.triggerShake(0.35, 0.15);

  if (isParry) ui.announce('极限弹反!', 'parry');
  else if (isPerfect) ui.announce('完美重杀!', 'perfect');

  if (mode === 'online' && netClient) {
    // 动作独立传输，shotType 始终使用服务端与 Worker 认可的五种基础球路。
    const kind = actionType === 'normal' ? actualShot : actionType;
    const wireShot = kind === 'dive_save' ? 'clear'
      : ['burst', 'net_kill', 'jump_smash'].includes(kind) ? 'smash'
      : SHOT_TYPES.includes(actualShot) ? actualShot : 'drive';
    safeCall(() => netClient.sendHit({ ...res, actionType, shotType: wireShot, isPerfect, isParry }));
  }
  return res;
}

const controls = createControls({
  canvas,
  settings,
  onSkipReplay: stopReplay,
  isReplaying: () => replayCtrl.isActive(),
  onCameraCycle: cycleCameraMode,
  onCameraSelect: setCameraMode,
  onShot: (shotType) => attemptPlayerShot(shotType, undefined, false),
  onServe: () => doServe()
});

function setCameraMode(mode) {
  const nextMode = CAMERA_MODES.includes(mode) ? mode : 'behind';
  renderer.setCameraMode?.(nextMode);
  settings = saveSettings({ cameraMode: nextMode });
  ui.updateCameraMode?.(nextMode);
  return nextMode;
}

function cycleCameraMode() {
  const index = CAMERA_MODES.indexOf(settings.cameraMode);
  return setCameraMode(CAMERA_MODES[(index + 1) % CAMERA_MODES.length]);
}

function setTheme(themeId) {
  const nextTheme = COURT_THEMES.includes(themeId) ? themeId : 'open';
  const applied = renderer.setTheme?.(nextTheme) || nextTheme;
  settings = saveSettings({ courtTheme: applied });
  ui.applySettingsUI?.(settings);
  if (!replayCtrl.isActive()) {
    renderer.render({
      nearPlayer,
      farPlayer,
      shuttle: renderedShuttle(0),
      landing,
      hitWindow: mode === 'spectator' ? null : hitWindow,
      matchState,
      dt: 0
    });
  }
  return applied;
}

function showSpeedRadarDemo(speedKmh = 342, shotType = 'smash') {
  const speed = Number.isFinite(Number(speedKmh)) ? Math.max(0, Math.round(Number(speedKmh))) : 342;
  const shot = typeof shotType === 'string' && shotType.trim() ? shotType.trim() : 'smash';
  const quality = (shot === 'blade_burst' || shot === 'burst')
    ? 'burst'
    : shot === 'parry'
      ? 'parry'
      : (shot === 'smash' || shot === 'net_kill')
        ? 'perfect'
        : 'good';
  ui.showSpeedRadar?.(speed, shot, quality);
  return { speedKmh: speed, shotType: shot, quality };
}

function applySettings(previous) {
  controls.applySettings?.(settings);
  ui.applySettingsUI?.(settings);
  if (!previous || previous.cameraMode !== settings.cameraMode) {
    renderer.setCameraMode?.(settings.cameraMode);
    ui.updateCameraMode?.(settings.cameraMode);
  }
  if (!previous || previous.courtTheme !== settings.courtTheme) {
    renderer.setTheme?.(settings.courtTheme || 'open');
  }
  if (!previous || previous.bgmEnabled !== settings.bgmEnabled) {
    audio.setBgmEnabled?.(settings.bgmEnabled !== false);
    ui.setBgmEnabled?.(settings.bgmEnabled !== false);
  }
}

function updateSettings(patch) {
  const previous = settings;
  settings = saveSettings(patch);
  applySettings(previous);
  return { ...settings };
}

applySettings();
renderProfile();
applyLoadout();

function scheduleNextServe() {
  clearServeTimer();
  if (reconnecting || peerReconnecting) return;
  const prepareServe = () => {
    serveTimer = null;
    if (mode === 'idle' || matchState.phase === 'match_over') return;
    resetRally();
    audio.playWhistle();
    if (isMatchPoint()) {
      audio.playMatchPointHeartbeat?.();
      ui.announce('赛点', 'warn', 1000);
    } else if (mode === 'spectator') {
      ui.announce?.(`${matchState.server === 'near' ? spectatorNearName : farName} 发球`, 'serve', 900);
    } else if (matchState.server === 'near') ui.announce('我方发球', 'serve', 900);
    else ui.announce('对手准备发球', 'serve', 900);
  };
  // 单机用回放替代局间等待。联机照常换发，即使对手已提前跳过。
  if (!isNetworkMatch() && replayCtrl.isActive()) afterReplay = prepareServe;
  else serveTimer = setTimeout(prepareServe, 1250);
}

function handleLanded(result) {
  const q = effectQuality(shuttle.shotType, shuttle.quality);
  if (result.landed && (shuttle.shotType === 'smash' || q === 'perfect' || q === 'parry' || q === 'burst')) {
    renderer.triggerSmashImpact?.(result.landPos, q);
  }
  if (mode === 'spectator' || matchState.phase === 'point_over' || matchState.phase === 'match_over') return;
  if (mode === 'training') {
    matchStats.rallyHistory.push(matchState.rallyCount);
    if (shuttle.lastHitter === 'far') trainingStreak = 0;
    matchState.server = 'far';
    resetRally();
    return;
  }
  const wasMatchPoint = isMatchPoint();
  const point = resolvePoint(matchState, result, shuttle);
  if (!point) return;
  recordPoint(point.scorer, wasMatchPoint);
  matchState.stats.longestRally = Math.max(matchState.stats.longestRally || 0, matchState.rallyCount);
  matchStats.longestRally = Math.max(matchStats.longestRally, matchState.rallyCount);
  matchState.phase = point.matchOver ? 'match_over' : 'point_over';
  syncBroadcastHud();

  const mine = point.scorer === 'near';
  audio.playWhistle();
  audio.playScore(mine);
  ui.announce(mine ? '得分!' : '失分', mine ? 'point' : 'warn', 950);

  if (mode === 'online' && netClient) {
    safeCall(() => netClient.sendPointClaim({
      scorer: point.scorer,
      reason: point.reason,
      landingResult: {
        hitNet: !!result.hitNet,
        landPos: result.landPos ? { ...result.landPos } : null
      }
    }));
    scheduleNextServe();
  } else if (point.matchOver) {
    finishMatch();
  } else {
    scheduleNextServe();
  }
}

function checkDirectionChange(now) {
  const { vx, vz } = nearPlayer;
  const speed = Math.hypot(vx, vz);
  // 允许摇杆短暂经过中心，只在速度方向反转超过 120° 时触发。
  if (lastFastMove && now - lastFastMove.time <= 150 && now - lastSqueakMs >= 450
      && speed > 1 && vx * lastFastMove.vx + vz * lastFastMove.vz < -0.5 * speed * lastFastMove.speed) {
    audio.playShoeSqueak?.(0.65);
    lastSqueakMs = now;
  }
  if (speed >= 3) lastFastMove = { vx, vz, speed, time: now };
}

function stepSimulation(dt, now) {
  if (isNetworkMatch()) {
    const alpha = 1 - Math.exp(-16 * dt);
    smoothPlayer(farPlayer, alpha);
    if (mode === 'spectator') {
      smoothPlayer(nearPlayer, alpha);
      advanceShuttle(dt, now);
      return;
    }
  }
  const move = controls.getMoveVector();
  let { x: moveX, z: moveZ } = move;
  if (settings.softAssist && matchState.phase === 'rally') {
    ({ moveX, moveZ } = applySoftMoveAssist(nearPlayer, move.x, move.z, shuttle, landing));
  }
  updatePlayerStamina(nearPlayer, moveX, moveZ, dt);
  if (moveX !== 0 || moveZ !== 0) {
    updatePlayerMovement(nearPlayer, moveX, moveZ, dt);
    checkDirectionChange(performance.now());
  } else if (mode === 'online') {
    nearPlayer.vx = nearPlayer.vz = 0;
  }
  if (tutorial) updateTutorial();

  if (aiController) {
    const cmd = aiController.update(dt, farPlayer, nearPlayer, shuttle, matchState, now);
    updatePlayerStamina(farPlayer, cmd?.moveX ?? 0, cmd?.moveZ ?? 0, dt);
    if (cmd) {
      if (cmd.moveX || cmd.moveZ) updatePlayerMovement(farPlayer, cmd.moveX, cmd.moveZ, dt);
      const aiServing = matchState.phase === 'serve' && matchState.server === 'far';
      if (cmd.wantHit && (matchState.phase === 'rally' || aiServing)) {
        const hw = evaluateHitWindow(farPlayer, shuttle, matchState);
        if (hw.canHit) {
          const beforeRally = matchState.rallyCount;
          const res = executeHit(shuttle, farPlayer, cmd.shotType || hw.recommendedShot || 'drive', cmd.aimX, now, matchState);
          if (res && res.ok !== false) {
            if (matchState.rallyCount === beforeRally) matchState.rallyCount += 1;
            matchStats.longestRally = Math.max(matchStats.longestRally, matchState.rallyCount);
            matchState.stats.longestRally = Math.max(matchState.stats.longestRally || 0, matchState.rallyCount);
            showHit(farPlayer, res.shotType || cmd.shotType, res.quality ?? 0.6, res.pos || shuttle.pos, res.actionType);
            if (aiServing) ui.announce('对手发球', 'serve', 800);
          }
        }
      }
    }
  }

  // 由网络层统一按 50ms 节流，避免帧时钟与发送时钟叠加丢帧。
  if (mode === 'online') {
    const { x, z, vx, vz } = nearPlayer;
    netClient.sendPos(x, z, vx, vz);
  }

  advanceShuttle(dt, now);
}

function advanceShuttle(dt, now) {
  if (shuttle.inFlight) {
    accumulator += dt;
    let substeps = 0;
    while (accumulator >= PHYSICS.DT && substeps < 12) {
      accumulator -= PHYSICS.DT;
      substeps++;
      // 在子步开始时采样，避免和同一时刻的击球帧重复。
      if (replayAccumulator >= 1 / REPLAY_FPS) pushReplayFrame();
      const step = stepShuttle(shuttle, PHYSICS.DT);
      if (!step) break;
      replayTime += PHYSICS.DT;
      replayAccumulator += PHYSICS.DT;
      netVib *= Math.exp(-3.85 * PHYSICS.DT);
      if ((step.hitNet || step.netClip) && now - lastNetSound > 180) {
        lastNetSound = now;
        netVib = 0.7;
        renderer.triggerNetShake(0.7);
        audio.playNet();
      }
      if (step.landed) {
        pushReplayFrame();
        handleLanded(step);
        accumulator = 0;
        break;
      }
    }
  } else {
    accumulator = 0;
  }
}

function renderedShuttle(dt) {
  const quality = effectQuality(shuttle.shotType, shuttle.quality);
  if (!shuttle.inFlight) shuttleCorrection = null;
  if (!shuttleCorrection) return quality === shuttle.quality ? shuttle : { ...shuttle, quality };
  const correction = shuttleCorrection;
  correction.age += dt;
  const weight = Math.max(0, 1 - correction.age / 0.08) ** 2;
  if (!weight) shuttleCorrection = null;
  return { ...shuttle, quality, pos: {
    x: shuttle.pos.x + weight * correction.x,
    y: shuttle.pos.y + weight * correction.y,
    z: shuttle.pos.z + weight * correction.z
  } };
}

function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dt = clamp(rawDt || 0, 0, 0.05);

  // 真实时间保持 240ms，再用 120ms 平滑恢复；联机始终走原时钟。
  const recovery = clamp((now - slowMoStart - 240) / 120, 0, 1);
  const timeScale = 0.35 + 0.65 * recovery * recovery * (3 - 2 * recovery);
  const simDt = aiController ? dt * timeScale : dt;
  renderer.setSlowMoFactor?.(timeScale);
  if (mode === 'training' && !resultRecorded && now >= trainingDeadline) {
    matchState.phase = 'match_over';
    matchState.winner = bestTrainingStreak > 0 ? 'near' : 'far';
    matchState.score.near = bestTrainingStreak;
    shuttle.inFlight = false;
    syncBroadcastHud();
    audio.playWhistle();
    finishMatch();
  }
  if (mode !== 'idle' && !resultRecorded && !reconnecting && !peerReconnecting
      && (!replayCtrl.isActive() || isNetworkMatch())) {
    if (aiController) singleTimeMs += simDt * 1000;
    stepSimulation(simDt, aiController ? singleTimeMs : now);
  }

  if (mode !== 'idle') {
    hitWindow = evaluateHitWindow(nearPlayer, shuttle, matchState);
    if (bufferedShot && canPlay()) {
      if (matchState.phase !== 'rally' || performance.now() > bufferedShot.expiresAt) {
        bufferedShot = null;
      } else if (hitWindow.canHit) {
        const { shotType } = bufferedShot;
        bufferedShot = null;
        attemptPlayerShot(shotType);
        hitWindow = evaluateHitWindow(nearPlayer, shuttle, matchState);
      }
    }
    landing = shuttle.inFlight ? predictLandingPoint(shuttle) : null;
    const { energy, stamina } = nearPlayer;
    ui.updateBars?.(nearPlayer.stamina, nearPlayer.energy, modeBadge(now), farPlayer.stamina);
    if (canPlay()) controls.updateHitWindowUI(hitWindow, matchState.phase, matchState.server === 'near', { energy, stamina });
    if (now - hudThrottle >= 100) {
      hudThrottle = now;
      ui.updateHUD({
        score: matchState.score,
        server: matchState.server,
        rallyCount: matchState.rallyCount
      });
    }
  }

  if (replayCtrl.isActive() && renderReplay(now)) return;

  // 先绘制击球帧，再定格画面，不阻塞输入、联机物理和 HUD 刷新。
  if (captureImpact) {
    captureImpact = false;
    holdFrameUntil = now + lastHitstopMs;
  } else if (now < holdFrameUntil) return;
  renderer.render({
    nearPlayer,
    farPlayer,
    shuttle: renderedShuttle(dt),
    landing,
    hitWindow: mode === 'spectator' ? null : hitWindow,
    matchState,
    dt
  });
}

function resize() {
  updateViewportState();
  safeCall(() => renderer.resize(canvas?.clientWidth || window.innerWidth, canvas?.clientHeight || window.innerHeight));
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
window.visualViewport?.addEventListener('resize', resize);
window.matchMedia?.('(pointer: coarse)')?.addEventListener?.('change', updateViewportState);
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch' && !touchDetected) {
    touchDetected = true;
    updateViewportState();
  }
}, { passive: true });
window.addEventListener('touchstart', () => {
  if (!touchDetected) {
    touchDetected = true;
    updateViewportState();
  }
}, { passive: true, once: true });
for (const ev of ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange']) {
  document.addEventListener(ev, syncFullscreenState);
}
resize();
syncFullscreenState();

function getState() {
  return {
    mode,
    isFullscreen: isGameFullscreen(),
    isTouch: Boolean(document.body?.classList?.contains('is-touch')),
    cameraMode: renderer.getCameraMode?.() || settings.cameraMode || 'behind',
    courtTheme: renderer.getTheme?.() || settings.courtTheme || 'open',
    tournamentRound: tournamentRound?.index ?? null,
    trainingStreak,
    bestTrainingStreak,
    dailyDateKey: daily?.dateKey ?? null,
    difficulty,
    nickname,
    farName,
    roomId,
    role: myRole,
    connected: netConnected,
    pingMs,
    reconnecting,
    peerReconnecting,
    spectatorCount,
    phase: matchState.phase,
    server: matchState.server,
    winner: matchState.winner,
    winScore: matchState.winScore,
    maxScore: matchState.maxScore,
    score: { near: matchState.score.near, far: matchState.score.far },
    rallyCount: matchState.rallyCount,
    matchStats: {
      ...matchState.stats,
      rallyHistory: [...matchStats.rallyHistory],
      speedSamples: [...matchStats.speedSamples]
    },
    stats: getMatchStats(),
    lastShotSpeedKmh: lastWinningHit?.speedKmh ?? 0,
    hitstopMs: lastHitstopMs,
    nearPlayer: { ...nearPlayer },
    farPlayer: { ...farPlayer },
    shuttle: {
      pos: { ...shuttle.pos },
      vel: { ...shuttle.vel },
      inFlight: shuttle.inFlight,
      lastHitter: shuttle.lastHitter,
      shotType: shuttle.shotType,
      quality: shuttle.quality,
      speed: shuttle.speed,
      touchedNet: shuttle.touchedNet
    },
    landing: landing ? { ...landing } : null,
    hitWindow: hitWindow ? { ...hitWindow } : null
  };
}

function getMatchStats() {
  const { speedSamples, rallyHistory } = matchStats;
  const totalSpeed = speedSamples.reduce((sum, speed) => sum + speed, 0);
  return {
    avgSpeedKmh: speedSamples.length ? totalSpeed / speedSamples.length : 0,
    maxSpeedKmh: Math.max(0, ...speedSamples),
    rallyHistory: [...rallyHistory],
    speedSamples: [...speedSamples],
    nearSmashes: matchState.stats.nearSmashes || 0,
    nearPerfects: matchState.stats.nearPerfects || 0,
    nearParries: matchState.stats.nearParries || 0,
    longestRally: Math.max(matchState.stats.longestRally || 0, matchStats.longestRally),
    smashes: matchStats.smashes || matchState.stats.nearSmashes || 0,
    perfects: matchStats.perfects || matchState.stats.nearPerfects || 0,
    parries: matchStats.parries || matchState.stats.nearParries || 0,
    rallyCount: matchState.rallyCount,
    score: { near: matchState.score.near, far: matchState.score.far }
  };
}

window.__game = {
  getState,
  requestGameFullscreen,
  exitGameFullscreen,
  toggleGameFullscreen,
  isGameFullscreen,
  triggerReplayDemo,
  isReplaying: () => replayCtrl.isActive(),
  skipReplay: stopReplay,
  getProfile: () => ({ ...profile }),
  selectLoadout,
  startTournament,
  startTraining,
  startDailyChallenge,
  getSettings: () => ({ ...settings }),
  setCameraMode: (mode) => setCameraMode(mode),
  cycleCameraMode: () => cycleCameraMode(),
  setTheme: (themeId) => setTheme(themeId),
  showSpeedRadarDemo,
  updateSettings,
  startSinglePlayer,
  createOnlineRoom,
  joinOnlineRoom,
  spectateRoom,
  copySpectateLink,
  startQuickMatch,
  triggerShot: (shotType, aimX) => attemptPlayerShot(shotType, aimX, true),
  forceServe: () => doServe(),
  setPlayerPos: (x, z) => {
    if (mode === 'spectator') return getState();
    nearPlayer.x = clamp(Number(x) || 0, -2.55, 2.55);
    nearPlayer.z = clamp(Number(z) || 0, 0.4, 6.6);
    nearPlayer.vx = 0;
    nearPlayer.vz = 0;
    return getState();
  },
  getMatchStats
};

ui.showHome();
const urlRoom = getRoomFromUrl();
if (urlRoom && getSpectateFromUrl()) spectateRoom(urlRoom);
else if (urlRoom) ui.setRoomFromUrl(urlRoom);
requestAnimationFrame(frame);
