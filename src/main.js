import {
  PHYSICS,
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
import { createNetClient, getRoomFromUrl, buildRoomInviteUrl } from './net.js';
import { createUI } from './ui.js';
import { loadSettings, saveSettings } from './settings.js';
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
  onToggleBgm: () => {
    audio.unlock();
    updateSettings({ bgmEnabled: settings.bgmEnabled === false });
  },
  onEmote: sendEmote,
  onReplayTutorial: replayTutorial,
  onSkipTutorial: finishTutorial,
  onLoadoutChange: selectLoadout,
  onStartTournament: startTournament,
  onStartTraining: startTraining,
  onStartDaily: startDailyChallenge,
  onNextTournamentRound: nextTournamentRound,
  onStartSingle: (difficulty) => startSinglePlayer(difficulty),
  onCreateRoom: () => createOnlineRoom(),
  onJoinRoom: (roomId) => joinOnlineRoom(roomId),
  onQuickMatch: () => startQuickMatch(),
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
let serveTimer = null;
let lastNetSound = 0;
let posThrottle = 0;
let hudThrottle = 0;
let lastFrameTime = performance.now();
let accumulator = 0;
let matchStats = freshStats();
let emoteReplyTimer = null;
let tutorial = null;
let lastSqueakMs = -Infinity;
let lastFastMove = null;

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
  return { ...profile };
}

function resetRally() {
  // 物理层换发保留装备和能量；特训无局间休息，体力也连续计算。
  const nearStamina = nearPlayer.stamina;
  const farStamina = farPlayer.stamina;
  resetForServe(matchState, nearPlayer, farPlayer, shuttle);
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
  if (mode === 'idle' || resultRecorded || !Object.hasOwn(EMOTE_LABELS, key)) return;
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
  if (mode !== 'online') return;
  showEmote('far', typeof data === 'string' ? data : data?.key ?? data?.emote);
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

function ensureNet() {
  if (netClient) return netClient;
  netClient = createNetClient({
    onConnected: () => {
      netConnected = true;
    },
    onDisconnected: () => {
      netConnected = false;
      ui.setWaitingStatus('连接中断，正在重连…');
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
      const info = data && typeof data === 'object' ? data : {};
      if (info.roomId) roomId = String(info.roomId).toUpperCase();
      if (info.role) myRole = info.role;
      const rival = info.opponentName || info.rivalName || info.peerName || '线上对手';
      startMatch({ mode: 'online', difficulty: 'club', farName: rival, resetScore: true });
      ui.announce('比赛开始', 'serve');
      if (info.score) applyAuthoritativeScore(info, true);
    },
    onMatchAI: (data) => {
      const info = data && typeof data === 'object' ? data : {};
      const diff = normalizeDifficulty(info.difficulty || info.level);
      const aiName = info.name || info.nickname || (AI_PRESETS[diff] && AI_PRESETS[diff].name) || 'AI 对手';
      startMatch({ mode: 'single', difficulty: diff, farName: `${aiName} (AI)`, resetScore: true });
      ui.announce('已匹配 AI 对手', 'serve');
    },
    onPeerPos: (data) => {
      if (!data || mode !== 'online') return;
      const src = data.player || data.pos || data;
      const vel = data.vel || src.vel || data;
      if (typeof src.x === 'number' && !Number.isNaN(src.x)) farPlayer.x = src.x;
      if (typeof src.z === 'number' && !Number.isNaN(src.z)) farPlayer.z = src.z;
      if (typeof vel.vx === 'number' && !Number.isNaN(vel.vx)) farPlayer.vx = vel.vx;
      if (typeof vel.vz === 'number' && !Number.isNaN(vel.vz)) farPlayer.vz = vel.vz;
    },
    onPeerHit: (data) => {
      if (!data || mode !== 'online') return;
      const hit = data.hit || data;
      applyRemoteHit(hit);
    },
    onPeerEmote: receiveEmote,
    onEmote: receiveEmote,
    onScoreUpdate: (data) => {
      if (!data) return;
      applyAuthoritativeScore(data);
    },
    onPeerLeft: () => {
      if (mode === 'online') {
        ui.announce('对手已离开', 'warn');
        ui.setWaitingStatus('对手已离开房间');
        setTimeout(() => { if (mode === 'online') backHome(); }, 1600);
      }
    },
    onPing: (value) => {
      const num = typeof value === 'number'
        ? value
        : (value && (value.rtt ?? value.ms ?? value.ping));
      if (typeof num === 'number' && Number.isFinite(num)) {
        pingMs = num;
        ui.setLatency(num);
      }
    },
    onError: (message) => {
      const text = typeof message === 'string' ? message : (message && message.message) || '联机出错';
      ui.announce(text, 'warn', 1600);
      ui.setWaitingStatus(text);
    }
  });
  const promise = safeCall(() => netClient.connect());
  if (promise && typeof promise.catch === 'function') promise.catch(() => {});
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

function showHit(player, shotType, quality, pos) {
  const q = effectQuality(shotType, quality);
  // 发球、双方回击和联机同步均在首个物理步衰减之前采样。
  const { x, y, z } = shuttle.vel;
  const speed = Math.hypot(x, y, z);
  if (Number.isFinite(speed)) {
    matchStats.speedSamples.push(speed * 3.6);
    if (shotType === 'smash' || q === 'burst' || (shotType === 'drive' && speed >= 35)) {
      audio.playWhoosh?.(clamp(speed / 80, 0, 1));
    }
  }
  if (player.side === 'near' && tutorial) updateTutorial(true);
  const stretched = Math.hypot(pos.x - player.x, pos.z - player.z) > 1.05;
  const poseHint = q === 'burst' ? 'jump_smash' : q === 'parry' || stretched ? 'dive_save'
    : shotType === 'smash' || q === 'perfect' ? 'jump_smash' : undefined;
  if (q === 'burst' || (aiController && (q === 'perfect' || q === 'parry'))) {
    slowMoStart = performance.now();
  }
  renderer.triggerPlayerSwing?.(player.side, shotType, q, poseHint);
  renderer.triggerHitEffect(pos, shotType, q);
  if (q === 'burst') {
    renderer.triggerShake(1.25, 0.35);
    audio.playHit('smash', 'perfect');
    ui.showHitFeedback?.('BLADE BURST!', 'burst');
    controls.triggerHaptic?.('perfect');
  }
}

function isMatchPoint() {
  const { score: { near, far }, winScore, maxScore } = matchState;
  const lead = Math.max(near, far);
  return lead >= maxScore - 1 || (lead >= winScore - 1 && near !== far);
}

function recordPoint(scorer, wasMatchPoint) {
  matchStats.rallyHistory.push(matchState.rallyCount);
  const perfectWinner = scorer === shuttle.lastHitter && shuttle.shotType === 'smash'
    && effectQuality(shuttle.shotType, shuttle.quality) === 'perfect';
  if (matchState.rallyCount >= 6 || perfectWinner) audio.playCrowdCheer?.(0.9);
  const big = shuttle.shotType === 'smash' || shuttle.quality === 'burst' || shuttle.quality === 'perfect' ||
    wasMatchPoint || isMatchPoint() || matchState.phase === 'match_over';
  renderer.triggerAudienceCheer?.(big ? 1.2 : 0.7);
}

function applyAuthoritativeScore(data, initial = false) {
  if (mode !== 'online' || resultRecorded) return;
  const previousTotal = matchState.score.near + matchState.score.far;
  const wasMatchPoint = isMatchPoint();
  if (data.score) {
    if (typeof data.score.near === 'number') matchState.score.near = data.score.near;
    if (typeof data.score.far === 'number') matchState.score.far = data.score.far;
  }
  if (data.server) matchState.server = data.server;
  if (data.winner !== undefined) matchState.winner = data.winner;
  if (data.phase) matchState.phase = data.phase;
  if (data.rallyCount !== undefined) matchState.rallyCount = data.rallyCount;
  // 本地已判分时，服务端确认同一分不再欢呼。
  const newPoint = matchState.score.near + matchState.score.far > previousTotal;
  if (!initial && newPoint) {
    recordPoint(data.scorer || matchState.server, wasMatchPoint);
    if (matchState.phase === 'point_over') scheduleNextServe();
  }
  if ((initial || newPoint) && matchState.phase === 'serve' && isMatchPoint()) {
    audio.playMatchPointHeartbeat?.();
  }
  if (matchState.phase === 'match_over') {
    audio.playWhistle();
    finishMatch();
  } else {
    ui.updateHUD({ score: matchState.score, server: matchState.server, rallyCount: matchState.rallyCount, pingMs });
  }
}

function applyRemoteHit(hit) {
  if (!hit || matchState.phase === 'match_over') return;
  const before = matchState.rallyCount;
  const shotType = hit.quality === 'burst' ? 'burst' : hit.shotType || 'drive';
  const quality = hit.quality ?? (hit.isParry ? 1.2 : hit.isPerfect ? 1 : 0.6);
  const q = hit.isParry ? 'parry' : hit.isPerfect ? 'perfect' : effectQuality(shotType, quality);
  const pos = hit.pos || null;
  const vel = hit.vel || null;
  if (vel && typeof vel.vx === 'number' && typeof vel.vy === 'number' && typeof vel.vz === 'number') {
    if (pos) shuttle.pos = { x: pos.x, y: pos.y, z: pos.z };
    shuttle.vel = { x: vel.vx, y: vel.vy, z: vel.vz };
    shuttle.inFlight = true;
    shuttle.lastHitter = 'far';
    shuttle.shotType = shotType;
    shuttle.quality = quality;
    shuttle.hitTime = performance.now();
    shuttle.speed = Math.hypot(vel.vx, vel.vy, vel.vz);
    shuttle.touchedNet = false;
  } else {
    const res = safeCall(() => executeHit(shuttle, farPlayer, shotType, hit.aimX, performance.now(), matchState));
    if (!res || res.ok === false) return;
  }
  if (hit.isServe || matchState.phase === 'serve') matchState.phase = 'rally';
  if (matchState.rallyCount === before) matchState.rallyCount += 1;
  matchStats.longestRally = Math.max(matchStats.longestRally, matchState.rallyCount);
  matchState.stats.longestRally = Math.max(matchState.stats.longestRally || 0, matchState.rallyCount);

  const isParry = q === 'parry';
  const isPerfect = q === 'perfect';
  showHit(farPlayer, shotType, q, pos || shuttle.pos);
  if (isParry) renderer.triggerShake(0.7, 0.25);
  else if (isPerfect) renderer.triggerShake(0.85, 0.3);
  lastHitstopMs = isParry ? 90 : isPerfect ? 75 : 0;
  if (shotType !== 'burst') audio.playHit(shotType, isParry ? { parry: true, value: 1.2 } : isPerfect ? { perfect: true, value: quality } : quality);
  if (isParry) ui.announce('极限弹反!', 'parry');
  else if (isPerfect) ui.announce('完美重杀!', 'perfect');
}

function startMatch({ mode: newMode, difficulty: diff = 'club', farName: rival = '对手', resetScore = true, round = null, challenge = null } = {}) {
  clearServeTimer();
  clearTimeout(emoteReplyTimer);
  cancelTutorial();
  lastFastMove = null;
  lastSqueakMs = -Infinity;
  bufferedShot = null;
  mode = newMode;
  tournamentRound = round;
  daily = challenge;
  resultRecorded = false;
  trainingStreak = bestTrainingStreak = 0;
  trainingDeadline = mode === 'training' ? performance.now() + 60000 : 0;
  if (mode !== 'online') roomId = '';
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
  accumulator = 0;
  slowMoStart = -Infinity;
  singleTimeMs = performance.now();
  lastHitstopMs = 0;
  aiController = mode === 'online' ? null : createAIController(difficulty, {
    mode: mode === 'training' ? 'training_smash' : 'standard', seed: daily?.seed
  });

  ui.showMatch({ nearName: nickname, farName, isOnline: mode === 'online' });
  ui.updateHUD({ score: matchState.score, server: matchState.server, rallyCount: 0, pingMs });
  controls.setVisible(true);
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
  ui.showResult({
    won, score: matchState.score, stats: summary, extraText, showNextRound,
    avgSpeedKmh, maxSpeedKmh, rallyHistory
  });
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

function startQuickMatch() {
  withNet(() => {
    safeCall(() => netClient.quickMatch(nickname));
  }, { mode: 'match', status: '寻找在线选手，8 秒未匹配将自动匹配 AI…' });
}

function cancelWaiting() {
  if (netClient) {
    safeCall(() => netClient.cancelMatch());
    safeCall(() => netClient.leaveRoom());
  }
  backHome();
}

function backHome() {
  clearServeTimer();
  clearTimeout(emoteReplyTimer);
  cancelTutorial();
  audio.stopBgm?.();
  if (netClient) safeCall(() => netClient.leaveRoom());
  bufferedShot = null;
  mode = 'idle';
  aiController = tournamentRound = daily = null;
  slowMoStart = -Infinity;
  controls.setVisible(false);
  ui.showHome();
}

function rematch() {
  if (mode === 'tournament') return startTournament();
  if (mode === 'training') return startTraining();
  if (mode === 'daily') return startDailyChallenge();
  if (mode === 'online' && netClient && netConnected) {
    startMatch({ mode: 'online', difficulty, farName, resetScore: true });
    safeCall(() => netClient.requestRematch());
  } else {
    startSinglePlayer(difficulty);
  }
}

function playerHitFeedback(hit) {
  ui.showHitFeedback?.(hit.timingLabel, hit.quality);
  const quality = effectQuality(hit.shotType, hit.quality);
  controls.triggerHaptic?.(quality === 'perfect' ? 'perfect'
    : quality === 'parry' ? 'parry' : hit.shotType === 'smash' ? 'smash' : 'light');
}

// 玩家击球 / 发球
function doServe() {
  audio.unlock();
  if (!matchState || matchState.phase === 'match_over') return null;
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
  showHit(nearPlayer, 'serve', res.quality ?? 0.6, res.pos || shuttle.pos);
  playerHitFeedback(res);
  audio.playHit('serve', res.quality);
  ui.announce('发球', 'serve', 780);
  if (mode === 'online' && netClient) safeCall(() => netClient.sendHit({ ...res, isServe: true }));
  return res;
}

function attemptPlayerShot(shotType, aimX, force = false) {
  if (!matchState || mode === 'idle' || matchState.phase === 'match_over') return null;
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

  bufferedShot = null;
  if (mode === 'training') {
    trainingStreak++;
    bestTrainingStreak = Math.max(bestTrainingStreak, trainingStreak);
  }
  if (res.shotType !== 'burst') playerHitFeedback(res);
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
  showHit(nearPlayer, res.shotType || effectiveShot, effect, res.pos || shuttle.pos);
  if (isParry) renderer.triggerShake(0.72, 0.24);
  else if (isPerfect) renderer.triggerShake(0.95, 0.3);
  else if (effectiveShot === 'smash') renderer.triggerShake(0.35, 0.15);

  if (res.shotType !== 'burst') audio.playHit(effectiveShot, isParry ? { parry: true, value: q } : isPerfect ? { perfect: true, value: q } : q);
  if (isParry) ui.announce('极限弹反!', 'parry');
  else if (isPerfect) ui.announce('完美重杀!', 'perfect');

  if (mode === 'online' && netClient) {
    // 保持旧服务端五球种协议，必杀由 quality 和实际速度向量标识。
    const wireShot = effectiveShot === 'burst' ? 'smash' : effectiveShot;
    safeCall(() => netClient.sendHit({ ...res, shotType: wireShot, isPerfect, isParry }));
  }
  return res;
}

const controls = createControls({
  canvas,
  onShot: (shotType) => attemptPlayerShot(shotType, undefined, false),
  onServe: () => doServe()
});

function applySettings(previous) {
  controls.applySettings?.(settings);
  ui.applySettingsUI?.(settings);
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
  serveTimer = setTimeout(() => {
    serveTimer = null;
    if (mode === 'idle' || matchState.phase === 'match_over') return;
    resetRally();
    audio.playWhistle();
    if (isMatchPoint()) {
      audio.playMatchPointHeartbeat?.();
      ui.announce('赛点', 'warn', 1000);
    } else if (matchState.server === 'near') ui.announce('我方发球', 'serve', 900);
    else ui.announce('对手准备发球', 'serve', 900);
  }, 1250);
}

function handleLanded(result) {
  const q = effectQuality(shuttle.shotType, shuttle.quality);
  if (result.landed && (shuttle.shotType === 'smash' || q === 'perfect' || q === 'parry' || q === 'burst')) {
    renderer.triggerSmashImpact?.(result.landPos, q);
  }
  if (matchState.phase === 'point_over' || matchState.phase === 'match_over') return;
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
  const move = controls.getMoveVector();
  let { x: moveX, z: moveZ } = move;
  if (settings.softAssist && matchState.phase === 'rally') {
    ({ moveX, moveZ } = applySoftMoveAssist(nearPlayer, move.x, move.z, shuttle, landing));
  }
  updatePlayerStamina(nearPlayer, moveX, moveZ, dt);
  if (moveX !== 0 || moveZ !== 0) {
    updatePlayerMovement(nearPlayer, moveX, moveZ, dt);
    checkDirectionChange(performance.now());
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
            const q = res.quality || 0.6;
            showHit(farPlayer, res.shotType || cmd.shotType, q, res.pos || shuttle.pos);
            audio.playHit(res.shotType || cmd.shotType, q);
            if (aiServing) ui.announce('对手发球', 'serve', 800);
          }
        }
      }
    }
  }

  if (mode === 'online' && netClient && now - posThrottle >= 50) {
    posThrottle = now;
    safeCall(() => netClient.sendPos({
      x: nearPlayer.x, z: nearPlayer.z, vx: nearPlayer.vx, vz: nearPlayer.vz
    }));
  }

  if (shuttle.inFlight) {
    accumulator += dt;
    let substeps = 0;
    while (accumulator >= PHYSICS.DT && substeps < 12) {
      accumulator -= PHYSICS.DT;
      substeps++;
      const step = stepShuttle(shuttle, PHYSICS.DT);
      if (!step) break;
      if ((step.hitNet || step.netClip) && now - lastNetSound > 180) {
        lastNetSound = now;
        renderer.triggerNetShake(0.7);
        audio.playNet();
      }
      if (step.landed) {
        handleLanded(step);
        accumulator = 0;
        break;
      }
    }
  } else {
    accumulator = 0;
  }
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
    audio.playWhistle();
    finishMatch();
  }
  if (mode !== 'idle' && !resultRecorded) {
    if (aiController) singleTimeMs += simDt * 1000;
    stepSimulation(simDt, aiController ? singleTimeMs : now);
  }

  if (mode !== 'idle') {
    hitWindow = evaluateHitWindow(nearPlayer, shuttle, matchState);
    if (bufferedShot) {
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
    ui.updateBars?.(stamina, energy, modeBadge(now));
    controls.updateHitWindowUI(hitWindow, matchState.phase, matchState.server === 'near', { energy, stamina });
    if (now - hudThrottle >= 100) {
      hudThrottle = now;
      ui.updateHUD({
        score: matchState.score,
        server: matchState.server,
        rallyCount: matchState.rallyCount,
        pingMs
      });
    }
  }

  const quality = effectQuality(shuttle.shotType, shuttle.quality);
  renderer.render({
    nearPlayer,
    farPlayer,
    shuttle: quality === shuttle.quality ? shuttle : { ...shuttle, quality },
    landing,
    hitWindow,
    matchState,
    dt
  });
}

function resize() {
  safeCall(() => renderer.resize(window.innerWidth, window.innerHeight));
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
resize();

function getState() {
  return {
    mode,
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
  getProfile: () => ({ ...profile }),
  selectLoadout,
  startTournament,
  startTraining,
  startDailyChallenge,
  getSettings: () => ({ ...settings }),
  updateSettings,
  startSinglePlayer,
  createOnlineRoom,
  joinOnlineRoom,
  startQuickMatch,
  triggerShot: (shotType, aimX) => attemptPlayerShot(shotType, aimX, true),
  forceServe: () => doServe(),
  setPlayerPos: (x, z) => {
    nearPlayer.x = clamp(Number(x) || 0, -2.55, 2.55);
    nearPlayer.z = clamp(Number(z) || 0, 0.4, 6.6);
    nearPlayer.vx = 0;
    nearPlayer.vz = 0;
    return getState();
  },
  getMatchStats
};

// URL 邀请码自动填入并提示一键加入
const urlRoom = getRoomFromUrl();
if (urlRoom) ui.setRoomFromUrl(urlRoom);

ui.showHome();
requestAnimationFrame(frame);
