// 现代羽联体育竞技界面：首页 / 等房 / HUD / 播报 / 战报
const $ = (id) => document.getElementById(id);

const ICON_SOUND = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"></polygon><line x1="16" y1="9" x2="21" y2="15"></line><line x1="21" y1="9" x2="16" y2="15"></line></svg>';

export function createUI(handlers = {}) {
  const homeScreen = $('home-screen');
  const waitingModal = $('waiting-modal');
  const resultScreen = $('result-screen');
  const hud = $('hud');
  const announcement = $('announcement');

  const nicknameInput = $('nickname-input');
  const diffCards = Array.from(document.querySelectorAll('.diff-card'));
  const startSingleBtn = $('start-single-btn');
  const createRoomBtn = $('create-room-btn');
  const quickMatchBtn = $('quick-match-btn');
  const joinRoomBtn = $('join-room-btn');
  const roomInput = $('room-input');
  const roomUrlHint = $('room-url-hint');
  const roomUrlText = $('room-url-text');
  const quickJoinBtn = $('quick-join-btn');

  const waitingKicker = $('waiting-kicker');
  const waitingTitle = $('waiting-title');
  const waitingStatus = $('waiting-status');
  const waitingCodeBox = $('waiting-code-box');
  const waitingRoomCode = $('waiting-room-code');
  const waitingLinkBox = $('waiting-link-box');
  const waitingInviteUrl = $('waiting-invite-url');
  const copyInviteBtn = $('copy-invite-btn');
  const cancelWaitBtn = $('cancel-wait-btn');

  const hudScoreNear = $('hud-score-near');
  const hudScoreFar = $('hud-score-far');
  const hudServeNear = $('hud-serve-near');
  const hudServeFar = $('hud-serve-far');
  const hudNameNear = $('hud-name-near');
  const hudNameFar = $('hud-name-far');
  const hudRally = $('hud-rally');
  const hudPing = $('hud-ping');
  const hudMuteBtn = $('hud-mute-btn');
  const hudExitBtn = $('hud-exit-btn');

  const resultKicker = $('result-kicker');
  const resultTitle = $('result-title');
  const resultScoreNear = $('result-score-near');
  const resultScoreFar = $('result-score-far');
  const statSmashes = $('stat-smashes');
  const statPerfects = $('stat-perfects');
  const statParries = $('stat-parries');
  const statLongest = $('stat-longest');
  const rematchBtn = $('rematch-btn');
  const backHomeBtn = $('back-home-btn');

  let selectedDifficulty = 'club';
  let urlRoom = '';
  let announceTimer = null;

  function normalizeRoom(raw) {
    return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  }

  function setDifficulty(id) {
    if (!id) return;
    selectedDifficulty = id;
    for (const card of diffCards) {
      const active = card.dataset.difficulty === id;
      card.classList.toggle('is-selected', active);
      card.setAttribute('aria-checked', active ? 'true' : 'false');
    }
  }

  function getNickname() {
    const name = (nicknameInput && nicknameInput.value || '').trim();
    return name || '羽刃玩家';
  }

  function setNickname(name) {
    if (nicknameInput) nicknameInput.value = String(name || '');
  }

  function setRoomFromUrl(roomId) {
    urlRoom = normalizeRoom(roomId);
    if (!urlRoom) return;
    if (roomInput) roomInput.value = urlRoom;
    if (roomUrlHint && roomUrlText) {
      roomUrlText.textContent = `检测到邀请房间 ${urlRoom}`;
      roomUrlHint.hidden = false;
    }
  }

  function announce(text, kind = 'serve', duration = 1150) {
    if (!announcement) return;
    announcement.textContent = String(text || '');
    announcement.className = `announcement kind-${kind} is-visible`;
    if (announceTimer) clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announcement.classList.remove('is-visible');
    }, duration);
  }

  function showHome() {
    if (waitingModal) waitingModal.hidden = true;
    if (resultScreen) resultScreen.hidden = true;
    if (hud) hud.hidden = true;
    if (homeScreen) homeScreen.hidden = false;
  }

  function showMatch({ nearName, farName, isOnline = false } = {}) {
    if (homeScreen) homeScreen.hidden = true;
    if (resultScreen) resultScreen.hidden = true;
    if (waitingModal) waitingModal.hidden = true;
    if (hud) hud.hidden = false;
    if (hudNameNear) hudNameNear.textContent = nearName || '我方';
    if (hudNameFar) hudNameFar.textContent = farName || '对手';
    if (hudPing) hudPing.hidden = !isOnline;
  }

  function showWaiting({ roomId = '', inviteUrl = '', mode = 'room', status = '' } = {}) {
    if (resultScreen) resultScreen.hidden = true;
    if (homeScreen) homeScreen.hidden = true;
    if (waitingModal) waitingModal.hidden = false;
    if (waitingKicker) waitingKicker.textContent = mode === 'match' ? 'QUICK MATCH' : 'FRIEND ROOM';
    if (waitingTitle) waitingTitle.textContent = mode === 'match' ? '正在快速匹配' : '等待对手加入';
    if (waitingStatus) {
      waitingStatus.textContent = status || (mode === 'match'
        ? '寻找在线选手，8 秒未匹配将自动匹配 AI'
        : '将房间码或邀请链接发送给好友，双端即刻开战');
    }
    const hasRoom = !!roomId;
    if (waitingCodeBox) waitingCodeBox.hidden = !hasRoom;
    if (waitingRoomCode) waitingRoomCode.textContent = hasRoom ? String(roomId) : '------';
    if (waitingLinkBox) waitingLinkBox.hidden = !inviteUrl;
    if (waitingInviteUrl) waitingInviteUrl.value = inviteUrl || '';
    if (copyInviteBtn) copyInviteBtn.textContent = '复制链接';
  }

  function setWaitingStatus(text) {
    if (waitingStatus) waitingStatus.textContent = String(text || '');
  }

  function hideWaiting() {
    if (waitingModal) waitingModal.hidden = true;
  }

  function updateHUD(state = {}) {
    const score = state.score || { near: 0, far: 0 };
    if (hudScoreNear) hudScoreNear.textContent = String(score.near ?? 0);
    if (hudScoreFar) hudScoreFar.textContent = String(score.far ?? 0);
    if (hudServeNear) hudServeNear.classList.toggle('is-server', state.server === 'near');
    if (hudServeFar) hudServeFar.classList.toggle('is-server', state.server === 'far');
    if (hudRally) hudRally.textContent = `${state.rallyCount ?? 0} 拍`;
    if (state.nearName && hudNameNear) hudNameNear.textContent = state.nearName;
    if (state.farName && hudNameFar) hudNameFar.textContent = state.farName;
    if (typeof state.pingMs === 'number' && hudPing) {
      hudPing.hidden = false;
      hudPing.textContent = `${Math.round(state.pingMs)} ms`;
    }
  }

  function setLatency(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return;
    if (hudPing) {
      hudPing.hidden = false;
      hudPing.textContent = `${Math.round(ms)} ms`;
    }
  }

  function setMuted(muted) {
    if (!hudMuteBtn) return;
    hudMuteBtn.innerHTML = muted ? ICON_MUTE : ICON_SOUND;
    hudMuteBtn.classList.toggle('is-muted', !!muted);
    hudMuteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }

  function showResult({ won = true, score = { near: 0, far: 0 }, stats = {} } = {}) {
    if (waitingModal) waitingModal.hidden = true;
    if (hud) hud.hidden = true;
    if (resultScreen) resultScreen.hidden = false;
    if (resultKicker) resultKicker.textContent = won ? 'VICTORY · 战报' : 'DEFEAT · 战报';
    if (resultTitle) {
      resultTitle.textContent = won ? '胜 利' : '惜 败';
      resultTitle.className = `result-title ${won ? 'is-win' : 'is-lose'}`;
    }
    if (resultScoreNear) resultScoreNear.textContent = String(score.near ?? 0);
    if (resultScoreFar) resultScoreFar.textContent = String(score.far ?? 0);
    if (statSmashes) statSmashes.textContent = String(stats.nearSmashes ?? stats.smashes ?? 0);
    if (statPerfects) statPerfects.textContent = String(stats.nearPerfects ?? stats.perfects ?? 0);
    if (statParries) statParries.textContent = String(stats.nearParries ?? stats.parries ?? 0);
    if (statLongest) statLongest.textContent = String(stats.longestRally ?? 0);
  }

  // 事件绑定
  for (const card of diffCards) {
    card.addEventListener('click', () => {
      setDifficulty(card.dataset.difficulty);
      if (typeof handlers.onDifficultyChange === 'function') handlers.onDifficultyChange(selectedDifficulty);
    });
  }
  setDifficulty('club');

  if (startSingleBtn) startSingleBtn.addEventListener('click', () => {
    if (typeof handlers.onStartSingle === 'function') handlers.onStartSingle(selectedDifficulty);
  });
  if (createRoomBtn) createRoomBtn.addEventListener('click', () => {
    if (typeof handlers.onNicknameChange === 'function') handlers.onNicknameChange(getNickname());
    if (typeof handlers.onCreateRoom === 'function') handlers.onCreateRoom();
  });
  if (quickMatchBtn) quickMatchBtn.addEventListener('click', () => {
    if (typeof handlers.onNicknameChange === 'function') handlers.onNicknameChange(getNickname());
    if (typeof handlers.onQuickMatch === 'function') handlers.onQuickMatch();
  });
  const submitJoin = () => {
    const code = normalizeRoom(roomInput && roomInput.value);
    if (!code) { announce('请输入房间号', 'warn'); return; }
    if (typeof handlers.onNicknameChange === 'function') handlers.onNicknameChange(getNickname());
    if (typeof handlers.onJoinRoom === 'function') handlers.onJoinRoom(code);
  };
  if (joinRoomBtn) joinRoomBtn.addEventListener('click', submitJoin);
  if (roomInput) roomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitJoin(); }
  });
  if (quickJoinBtn) quickJoinBtn.addEventListener('click', () => {
    if (!urlRoom) return;
    if (typeof handlers.onNicknameChange === 'function') handlers.onNicknameChange(getNickname());
    if (typeof handlers.onJoinRoom === 'function') handlers.onJoinRoom(urlRoom);
  });
  if (nicknameInput) nicknameInput.addEventListener('input', () => {
    if (typeof handlers.onNicknameChange === 'function') handlers.onNicknameChange(getNickname());
  });
  if (cancelWaitBtn) cancelWaitBtn.addEventListener('click', () => {
    if (typeof handlers.onCancelMatch === 'function') handlers.onCancelMatch();
    else showHome();
  });
  if (copyInviteBtn) copyInviteBtn.addEventListener('click', async () => {
    const url = waitingInviteUrl ? waitingInviteUrl.value : '';
    if (!url) return;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch (_) { /* fallback below */ }
    if (!ok && waitingInviteUrl) {
      try {
        waitingInviteUrl.select();
        ok = document.execCommand('copy');
      } catch (_) { ok = false; }
    }
    copyInviteBtn.textContent = ok ? '已复制' : '请手动复制';
    setTimeout(() => { copyInviteBtn.textContent = '复制链接'; }, 1800);
  });
  if (rematchBtn) rematchBtn.addEventListener('click', () => {
    if (typeof handlers.onRematch === 'function') handlers.onRematch();
  });
  if (backHomeBtn) backHomeBtn.addEventListener('click', () => {
    if (typeof handlers.onBackHome === 'function') handlers.onBackHome();
  });
  if (hudMuteBtn) hudMuteBtn.addEventListener('click', () => {
    if (typeof handlers.onToggleMute === 'function') handlers.onToggleMute();
  });
  if (hudExitBtn) hudExitBtn.addEventListener('click', () => {
    if (typeof handlers.onExit === 'function') handlers.onExit();
    else if (typeof handlers.onBackHome === 'function') handlers.onBackHome();
  });

  return {
    showHome,
    showMatch,
    showWaiting,
    setWaitingStatus,
    hideWaiting,
    showResult,
    updateHUD,
    setLatency,
    setMuted,
    announce,
    setDifficulty,
    getDifficulty: () => selectedDifficulty,
    getNickname,
    setNickname,
    setRoomFromUrl,
    getRoomInput: () => normalizeRoom(roomInput && roomInput.value),
    getUrlRoom: () => urlRoom,
    normalizeRoom
  };
}
