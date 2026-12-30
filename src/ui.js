// 现代羽联体育竞技界面：首页 / 等房 / HUD / 播报 / 战报
const $ = (id) => document.getElementById(id);

const ICON_SOUND = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"></polygon><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path></svg>';
const ICON_MUTE = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 3 9 3 15 6 15 11 19 11 5"></polygon><line x1="16" y1="9" x2="21" y2="15"></line><line x1="21" y1="9" x2="16" y2="15"></line></svg>';
const HIT_FEEDBACK_QUALITIES = new Set(['burst', 'perfect', 'parry', 'good', 'late', 'serve']);

function resolveHitQuality(label, quality) {
  if (typeof quality === 'string') {
    const q = quality.trim().toLowerCase();
    if (HIT_FEEDBACK_QUALITIES.has(q)) return q;
  }
  const upper = String(label || '').toUpperCase();
  if (upper.includes('BURST') || upper.includes('必杀') || upper.includes('奥义') || upper.includes('羽刃')) return 'burst';
  if (upper.includes('PARRY') || upper.includes('弹反')) return 'parry';
  if (upper.includes('PERFECT') || upper.includes('完美')) return 'perfect';
  if (upper.includes('SERVE') || upper.includes('发球')) return 'serve';
  if (upper.includes('LATE') || upper.includes('偏晚') || upper.includes('勉强')) return 'late';
  if (upper.includes('GOOD') || upper.includes('精准') || upper.includes('漂亮')) return 'good';
  if (typeof quality === 'number' && Number.isFinite(quality)) {
    if (quality >= 1.15) return 'parry';
    if (quality >= 0.98) return 'perfect';
    if (quality >= 0.72) return 'good';
    return 'late';
  }
  return 'good';
}

function formatSensitivity(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '1.0x';
  if (num > 5) return `${Math.round(num)}%`;
  const rounded1 = Math.round(num * 10) / 10;
  return Math.abs(num - rounded1) < 0.005 ? `${num.toFixed(1)}x` : `${num.toFixed(2)}x`;
}

export function createUI(handlers = {}) {
  const homeScreen = $('home-screen');
  const waitingModal = $('waiting-modal');
  const settingsModal = $('settings-modal');
  const resultScreen = $('result-screen');
  const hud = $('hud');
  const announcement = $('announcement');
  const hitFeedback = $('hit-feedback');

  const nicknameInput = $('nickname-input');
  const profileBanner = $('profile-banner');
  const profileRankName = $('profile-rank-name');
  const profileWins = $('profile-wins');
  const profileStreak = $('profile-streak');
  const profilePerfects = $('profile-perfects');
  const profileLongestRally = $('profile-longest-rally');
  const characterGrid = $('character-grid');
  const racketGrid = $('racket-grid');
  const diffCards = Array.from(document.querySelectorAll('.diff-card'));
  const startSingleBtn = $('start-single-btn');
  const startTournamentBtn = $('start-tournament-btn');
  const startTrainingBtn = $('start-training-btn');
  const startDailyBtn = $('start-daily-btn');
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
  const hudBars = $('hud-bars');
  const hudStaminaFill = $('hud-stamina-fill');
  const hudEnergyFill = $('hud-energy-fill');
  const hudEnergyLabel = $('hud-energy-label');
  const hudModeBadge = $('hud-mode-badge');
  const hudSettingsBtn = $('hud-settings-btn');
  const homeSettingsBtn = $('home-settings-btn');
  const closeSettingsBtn = $('close-settings-btn');
  const hudMuteBtn = $('hud-mute-btn');
  const hudExitBtn = $('hud-exit-btn');

  const settingControlBtns = Array.from(document.querySelectorAll('[data-setting-control]'));
  const settingHandBtns = Array.from(document.querySelectorAll('[data-setting-hand]'));
  const settingSensitivity = $('setting-sensitivity');
  const settingSensitivityVal = $('setting-sensitivity-val');
  const settingSoftAssist = $('setting-soft-assist');
  const settingHaptics = $('setting-haptics');

  const resultKicker = $('result-kicker');
  const resultTitle = $('result-title');
  const resultScoreNear = $('result-score-near');
  const resultScoreFar = $('result-score-far');
  const statSmashes = $('stat-smashes');
  const statPerfects = $('stat-perfects');
  const statParries = $('stat-parries');
  const statLongest = $('stat-longest');
  const resultExtra = $('result-extra');
  const nextRoundBtn = $('next-round-btn');
  const rematchBtn = $('rematch-btn');
  const backHomeBtn = $('back-home-btn');

  let selectedDifficulty = 'club';
  let selectedCharacter = (characterGrid?.querySelector('[data-character].is-selected')?.dataset.character)
    || (characterGrid?.querySelector('[data-character]')?.dataset.character) || 'linfeng';
  let selectedRacket = (racketGrid?.querySelector('[data-racket].is-selected')?.dataset.racket)
    || (racketGrid?.querySelector('[data-racket]')?.dataset.racket) || 'carbon';
  let urlRoom = '';
  let announceTimer = null;
  let hitFeedbackTimer = null;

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

  function showHitFeedback(label, quality = 'good') {
    const text = String(label || '').trim();
    if (!text || !hitFeedback) return;
    const q = resolveHitQuality(text, quality);
    if (hitFeedbackTimer) clearTimeout(hitFeedbackTimer);
    hitFeedback.hidden = false;
    hitFeedback.textContent = text;
    hitFeedback.className = `hit-feedback quality-${q}`;
    void hitFeedback.offsetWidth;
    hitFeedback.classList.add('is-visible');
    const duration = q === 'burst' ? 1200 : (q === 'perfect' || q === 'parry' ? 960 : 720);
    hitFeedbackTimer = setTimeout(() => {
      hitFeedback.classList.remove('is-visible');
      hitFeedbackTimer = null;
    }, duration);
  }

  function renderProfile(profile = {}, rankInfo = null) {
    const p = profile && typeof profile === 'object' ? profile : {};
    const r = rankInfo && typeof rankInfo === 'object' ? rankInfo : (p.rankInfo || null);
    if (profileBanner) profileBanner.hidden = false;
    if (profileRankName) {
      const rankLabel = typeof rankInfo === 'string'
        ? rankInfo
        : (r?.name || r?.label || r?.title || p.rankName || '青铜');
      profileRankName.textContent = String(rankLabel);
      if (r && typeof r.color === 'string' && r.color.trim()) {
        profileRankName.style.color = r.color;
        profileRankName.style.borderColor = r.color;
      } else {
        profileRankName.style.color = '';
        profileRankName.style.borderColor = '';
      }
    }
    if (profileWins) profileWins.textContent = String(p.wins ?? p.totalWins ?? 0);
    if (profileStreak) profileStreak.textContent = String(p.currentStreak ?? p.winStreak ?? p.streak ?? p.bestStreak ?? 0);
    if (profilePerfects) profilePerfects.textContent = String(p.totalPerfects ?? p.perfects ?? 0);
    if (profileLongestRally) profileLongestRally.textContent = String(p.longestRally ?? p.bestRally ?? 0);
  }

  function setLoadoutUI(characterId, racketId) {
    let charId = characterId;
    let rackId = racketId;
    if (characterId && typeof characterId === 'object') {
      charId = characterId.characterId;
      rackId = characterId.racketId;
    }
    if (charId) {
      selectedCharacter = String(charId);
      const cards = characterGrid
        ? characterGrid.querySelectorAll('[data-character]')
        : document.querySelectorAll('[data-character]');
      for (const card of cards) {
        const active = card.dataset.character === selectedCharacter;
        card.classList.toggle('is-selected', active);
        card.classList.toggle('is-active', active);
        card.setAttribute('aria-checked', active ? 'true' : 'false');
        card.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
    if (rackId) {
      selectedRacket = String(rackId);
      const cards = racketGrid
        ? racketGrid.querySelectorAll('[data-racket]')
        : document.querySelectorAll('[data-racket]');
      for (const card of cards) {
        const active = card.dataset.racket === selectedRacket;
        card.classList.toggle('is-selected', active);
        card.classList.toggle('is-active', active);
        card.setAttribute('aria-checked', active ? 'true' : 'false');
        card.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
  }

  function updateBars(stamina, energy, modeLabel) {
    if (hudStaminaFill && stamina !== undefined) {
      const raw = Number(stamina);
      if (Number.isFinite(raw)) {
        const pct = Math.max(0, Math.min(100, raw <= 1 ? raw * 100 : raw));
        hudStaminaFill.style.width = `${pct.toFixed(1)}%`;
        hudStaminaFill.classList.toggle('is-low', pct < 28);
      }
    }
    if (energy !== undefined) {
      const raw = Number(energy);
      if (Number.isFinite(raw)) {
        const pct = Math.max(0, Math.min(100, raw));
        const ready = pct >= 99.5;
        if (hudEnergyFill) {
          hudEnergyFill.style.width = `${pct.toFixed(1)}%`;
          hudEnergyFill.classList.toggle('is-full', ready);
          hudEnergyFill.classList.toggle('is-ready', ready);
        }
        if (hudEnergyLabel) {
          hudEnergyLabel.textContent = ready ? '就绪!' : `${Math.round(pct)}%`;
          hudEnergyLabel.classList.toggle('is-full', ready);
          hudEnergyLabel.classList.toggle('is-ready', ready);
        }
      }
    }
    if (hudModeBadge && modeLabel !== undefined) {
      const label = String(modeLabel || '').trim();
      hudModeBadge.hidden = !label;
      if (label) hudModeBadge.textContent = label;
    }
  }

  function openSettings() {
    if (!settingsModal) return;
    settingsModal.hidden = false;
    handlers.onSettingsOpen?.();
  }

  function closeSettings() {
    if (!settingsModal) return;
    settingsModal.hidden = true;
    handlers.onSettingsClose?.();
  }

  function syncToggleEl(el, value) {
    if (!el || value === undefined) return;
    const enabled = !!value;
    if (el.tagName === 'INPUT' && el.type === 'checkbox') {
      el.checked = enabled;
    } else {
      el.classList.toggle('is-active', enabled);
      el.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    }
  }

  function applySettingsUI(settings = {}) {
    if (!settings || typeof settings !== 'object') return;
    if (settings.controlMode !== undefined) {
      const modeVal = String(settings.controlMode);
      for (const btn of settingControlBtns) {
        const active = btn.dataset.settingControl === modeVal;
        btn.classList.toggle('is-active', active);
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      }
    }
    if (settings.handedness !== undefined) {
      const handVal = String(settings.handedness);
      for (const btn of settingHandBtns) {
        const active = btn.dataset.settingHand === handVal;
        btn.classList.toggle('is-active', active);
        btn.classList.toggle('is-selected', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      }
    }
    const rawSensitivity = settings.joySensitivity ?? settings.sensitivity;
    if (rawSensitivity !== undefined) {
      const num = Number(rawSensitivity);
      if (Number.isFinite(num)) {
        if (settingSensitivity) settingSensitivity.value = String(num);
        if (settingSensitivityVal) settingSensitivityVal.textContent = formatSensitivity(num);
      }
    }
    if (settings.softAssist !== undefined) {
      syncToggleEl(settingSoftAssist, settings.softAssist);
    }
    if (settings.haptics !== undefined) {
      syncToggleEl(settingHaptics, settings.haptics);
    }
  }

  function showHome() {
    if (waitingModal) waitingModal.hidden = true;
    if (settingsModal) settingsModal.hidden = true;
    if (resultScreen) resultScreen.hidden = true;
    if (hud) hud.hidden = true;
    if (hitFeedback) hitFeedback.classList.remove('is-visible');
    if (homeScreen) homeScreen.hidden = false;
  }

  function showMatch({ nearName, farName, isOnline = false, modeLabel } = {}) {
    if (homeScreen) homeScreen.hidden = true;
    if (resultScreen) resultScreen.hidden = true;
    if (waitingModal) waitingModal.hidden = true;
    if (settingsModal) settingsModal.hidden = true;
    if (hud) hud.hidden = false;
    if (hudBars) hudBars.hidden = false;
    if (hudNameNear) hudNameNear.textContent = nearName || '我方';
    if (hudNameFar) hudNameFar.textContent = farName || '对手';
    if (hudPing) hudPing.hidden = !isOnline;
    if (modeLabel !== undefined) updateBars(undefined, undefined, modeLabel);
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

  function showResult({
    won = true,
    score = { near: 0, far: 0 },
    stats = {},
    extraHtml = '',
    extraText = '',
    showNextRound = false,
    nextRoundLabel = ''
  } = {}) {
    if (waitingModal) waitingModal.hidden = true;
    if (settingsModal) settingsModal.hidden = true;
    if (hud) hud.hidden = true;
    if (hitFeedback) hitFeedback.classList.remove('is-visible');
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
    if (resultExtra) {
      if (extraHtml) {
        resultExtra.innerHTML = String(extraHtml);
        resultExtra.hidden = false;
      } else if (extraText) {
        resultExtra.textContent = String(extraText);
        resultExtra.hidden = false;
      } else {
        resultExtra.textContent = '';
        resultExtra.hidden = true;
      }
    }
    if (nextRoundBtn) {
      nextRoundBtn.hidden = !showNextRound;
      if (nextRoundLabel) nextRoundBtn.textContent = String(nextRoundLabel);
    }
  }

  // 事件绑定
  if (characterGrid) {
    characterGrid.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('[data-character]') : null;
      if (!card || !characterGrid.contains(card)) return;
      const charId = card.dataset.character;
      if (!charId) return;
      setLoadoutUI(charId, selectedRacket);
      handlers.onLoadoutChange?.(selectedCharacter, selectedRacket);
    });
  }
  if (racketGrid) {
    racketGrid.addEventListener('click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('[data-racket]') : null;
      if (!card || !racketGrid.contains(card)) return;
      const rackId = card.dataset.racket;
      if (!rackId) return;
      setLoadoutUI(selectedCharacter, rackId);
      handlers.onLoadoutChange?.(selectedCharacter, selectedRacket);
    });
  }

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
  if (startTournamentBtn) startTournamentBtn.addEventListener('click', () => {
    handlers.onStartTournament?.();
  });
  if (startTrainingBtn) startTrainingBtn.addEventListener('click', () => {
    handlers.onStartTraining?.();
  });
  if (startDailyBtn) startDailyBtn.addEventListener('click', () => {
    handlers.onStartDaily?.();
  });
  if (nextRoundBtn) nextRoundBtn.addEventListener('click', () => {
    if (typeof handlers.onNextTournamentRound === 'function') handlers.onNextTournamentRound();
    else handlers.onNextRound?.();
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

  // 设置弹窗与操控配置事件绑定
  if (hudSettingsBtn) hudSettingsBtn.addEventListener('click', openSettings);
  if (homeSettingsBtn) homeSettingsBtn.addEventListener('click', openSettings);
  if (closeSettingsBtn) closeSettingsBtn.addEventListener('click', closeSettings);
  if (settingsModal) {
    settingsModal.addEventListener('click', (e) => {
      if (e.target === settingsModal) closeSettings();
    });
  }
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && settingsModal && !settingsModal.hidden) {
      closeSettings();
    }
  });

  for (const btn of settingControlBtns) {
    btn.addEventListener('click', () => {
      const controlMode = btn.dataset.settingControl;
      if (!controlMode) return;
      applySettingsUI({ controlMode });
      handlers.onSettingsChange?.({ controlMode });
    });
  }
  for (const btn of settingHandBtns) {
    btn.addEventListener('click', () => {
      const handedness = btn.dataset.settingHand;
      if (!handedness) return;
      applySettingsUI({ handedness });
      handlers.onSettingsChange?.({ handedness });
    });
  }
  if (settingSensitivity) {
    const onSensitivity = () => {
      const sensitivity = Number(settingSensitivity.value);
      if (!Number.isFinite(sensitivity)) return;
      if (settingSensitivityVal) settingSensitivityVal.textContent = formatSensitivity(sensitivity);
      handlers.onSettingsChange?.({ joySensitivity: sensitivity, sensitivity });
    };
    settingSensitivity.addEventListener('input', onSensitivity);
    settingSensitivity.addEventListener('change', onSensitivity);
  }
  if (settingSoftAssist) {
    const isCheckbox = settingSoftAssist.tagName === 'INPUT' && settingSoftAssist.type === 'checkbox';
    settingSoftAssist.addEventListener(isCheckbox ? 'change' : 'click', () => {
      const softAssist = isCheckbox ? !!settingSoftAssist.checked : !settingSoftAssist.classList.contains('is-active');
      if (!isCheckbox) syncToggleEl(settingSoftAssist, softAssist);
      handlers.onSettingsChange?.({ softAssist });
    });
  }
  if (settingHaptics) {
    const isCheckbox = settingHaptics.tagName === 'INPUT' && settingHaptics.type === 'checkbox';
    settingHaptics.addEventListener(isCheckbox ? 'change' : 'click', () => {
      const haptics = isCheckbox ? !!settingHaptics.checked : !settingHaptics.classList.contains('is-active');
      if (!isCheckbox) syncToggleEl(settingHaptics, haptics);
      handlers.onSettingsChange?.({ haptics });
    });
  }

  return {
    showHome,
    showMatch,
    showWaiting,
    setWaitingStatus,
    hideWaiting,
    showResult,
    updateHUD,
    updateBars,
    renderProfile,
    setLoadoutUI,
    getLoadout: () => ({ characterId: selectedCharacter, racketId: selectedRacket }),
    setLatency,
    setMuted,
    announce,
    showHitFeedback,
    applySettingsUI,
    openSettings,
    closeSettings,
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
