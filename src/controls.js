import { CAMERA_MODES } from './settings.js';

// 双控、单手拇指手势与 PC 键鼠共用同一套移动、出拍接口。
const DEFAULT_SETTINGS = {
  controlMode: 'dual', handedness: 'right', joySensitivity: 1,
  softAssist: true, haptics: true
};

const HAPTICS = {
  light: 12, smash: [18, 18, 28], perfect: [24, 16, 42], parry: [20, 14, 38]
};

const FLICK_WINDOW_MS = 140;
const FLICK_SPEED = 0.3; // px/ms
const DOUBLE_SMASH_MS = 280;

const SHOT_BUTTONS = [
  { type: 'net', label: '搓网', key: 'U/H' },
  { type: 'feint', label: '假动作', key: 'I/F' },
  { type: 'clear', label: '高远', key: 'J' },
  { type: 'drive', label: '平抽', key: 'K' },
  { type: 'drop', label: '劈吊', key: 'L' },
  { type: 'smash', label: '重杀', key: 'SPACE' }
];

const KEY_TO_SHOT = {
  KeyJ: 'clear',
  KeyU: 'net', KeyH: 'net', KeyI: 'feint', KeyF: 'feint',
  KeyK: 'drive',
  KeyL: 'drop',
  Space: 'smash',
  KeyB: 'burst'
};

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0]
};

function onehandShot(dx, dy) {
  if (Math.abs(dy) >= Math.abs(dx) * 0.8) {
    if (dy < -28) return 'clear';
    if (dy > 28) return 'smash';
  }
  return Math.abs(dx) > 32 ? 'drive' : null;
}

export function createControls({
  canvas, onShot, onServe, settings, onCameraCycle, onCameraSelect, onSkipReplay, isReplaying
} = {}) {
  const host = (canvas && canvas.parentElement) || document.body;
  const root = document.createElement('div');
  root.className = 'touch-layer';
  root.hidden = true;

  const moveZone = document.createElement('div');
  moveZone.className = 'move-zone';
  moveZone.setAttribute('aria-label', '移动区域');

  const joyBase = document.createElement('div');
  joyBase.className = 'joy-base';
  const joyKnob = document.createElement('div');
  joyKnob.className = 'joy-knob';
  joyBase.appendChild(joyKnob);

  const swipeZone = document.createElement('div');
  swipeZone.className = 'swipe-zone';
  swipeZone.setAttribute('aria-label', '划屏击球区域');

  const onehandZone = document.createElement('div');
  onehandZone.className = 'onehand-zone';
  const ring = document.createElement('div');
  ring.className = 'onehand-ring';
  const thumb = document.createElement('div');
  thumb.className = 'onehand-thumb';
  ring.appendChild(thumb);
  const hint = document.createElement('div');
  hint.className = 'onehand-hint';
  hint.textContent = '滑动走位 · 上高远/平滑抽/下重杀/点吊球';
  onehandZone.appendChild(ring);
  onehandZone.appendChild(hint);

  const pcHints = document.createElement('div');
  pcHints.className = 'pc-hints';
  pcHints.textContent = 'WASD / 方向键 走位 · J 高远 · K 平抽 · L 劈吊 · U/H 搓网 · I/F 假动作 · B 必杀 · Space 重杀/发球';

  root.appendChild(moveZone);
  root.appendChild(swipeZone);
  root.appendChild(joyBase);
  root.appendChild(onehandZone);
  root.appendChild(pcHints);

  const buttons = new Map();
  for (const cfg of SHOT_BUTTONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shot-btn';
    btn.dataset.shot = cfg.type;
    btn.setAttribute('aria-label', `${cfg.label}（${cfg.key}）`);
    btn.innerHTML = `<span class="shot-label">${cfg.label}</span><span class="shot-key">${cfg.key}</span>`;
    root.appendChild(btn);
    buttons.set(cfg.type, btn);
  }

  const burstButton = document.createElement('button');
  burstButton.type = 'button';
  burstButton.className = 'shot-btn shot-btn-burst';
  burstButton.dataset.shot = 'burst';
  burstButton.hidden = true;
  burstButton.innerHTML = '⚡羽刃必杀<small>B</small>';
  root.appendChild(burstButton);
  buttons.set('burst', burstButton);

  // 四键最高沿为安全区上方 196px。窄屏给浮动摇杆留出半径，单手模式放在手势区上方。
  const burstStyle = document.createElement('style');
  burstStyle.textContent = `
    .touch-layer.mode-onehand .shot-btn:is([data-shot="net"],[data-shot="feint"]) {
      display:flex;
    }
    @media (orientation: landscape) and (max-height: 540px) {
      .touch-layer .shot-btn:is([data-shot="net"],[data-shot="feint"]) {
        --edge: 220px;
        bottom: calc(var(--safe-bottom, 0px) + 32px);
      }
      .touch-layer .shot-btn[data-shot="net"] { bottom: calc(var(--safe-bottom, 0px) + 86px); }
    }
    .touch-layer .shot-btn[data-shot="feint"]:disabled {
      background:linear-gradient(to top,#485163 var(--remaining),#105364 var(--remaining));
      opacity:.72;
    }
    .touch-layer .shot-btn-burst.is-burst-ready {
      display: flex;
      right: calc(12px * var(--ctrl-scale, 1));
      bottom: calc(var(--safe-bottom, 0px) + 208px * var(--ctrl-scale, 1));
      width: calc(50% - 86px);
      min-width: 44px;
      max-width: calc(104px * var(--ctrl-scale, 1));
      height: calc(46px * var(--ctrl-scale, 1));
      padding: 0;
      border: 2px solid #fff4b0;
      border-radius: calc(23px * var(--ctrl-scale, 1));
      background: linear-gradient(165deg, #fff7bb, #ffca29 48%, #f5820b);
      color: #422000;
      font-size: calc(13px * var(--ctrl-scale, 1));
      line-height: 1.1;
      white-space: normal;
      animation: gold-pulse 0.65s ease-in-out infinite alternate;
    }
    .touch-layer.controls-left-handed .shot-btn-burst { left: calc(12px * var(--ctrl-scale, 1)); right: auto; }
    .touch-layer.mode-onehand .shot-btn-burst { bottom: calc(50% + 8px); }
  `;
  root.appendChild(burstStyle);

  const smashButton = buttons.get('smash');
  const smashLabel = smashButton.querySelector('.shot-label');
  const timingTargets = [smashButton, ring];
  host.appendChild(root);

  const config = { ...DEFAULT_SETTINGS };
  let visible = false;
  let phase = 'serve';
  let burstReady = false;
  let pendingSmash = null;
  let smashTime = 0;
  let perfect = false;
  let parry = false;
  let joyPointerId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let joyRadius = 44;
  let gesture = null;
  let joyX = 0;
  let joyZ = 0;
  const keysDown = new Set();
  let swipePointerId = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeStartTime = 0;
  let swipeConsumed = false;
  const activeButtonPointers = new Map();

  function applySettings(next = {}) {
    if (!next || typeof next !== 'object') return;
    const mode = next.controlMode === 'dual' || next.controlMode === 'onehand'
      ? next.controlMode : config.controlMode;
    const hand = next.handedness === 'right' || next.handedness === 'left'
      ? next.handedness : config.handedness;
    if (mode !== config.controlMode || hand !== config.handedness) resetPointers();
    config.controlMode = mode;
    config.handedness = hand;
    if (Number.isFinite(next.joySensitivity)) {
      config.joySensitivity = Math.max(0.7, Math.min(1.5, next.joySensitivity));
    }
    if (typeof next.softAssist === 'boolean') config.softAssist = next.softAssist;
    if (typeof next.haptics === 'boolean') config.haptics = next.haptics;

    const single = config.controlMode === 'onehand';
    root.classList.toggle('controls-left-handed', config.handedness === 'left');
    root.classList.toggle('mode-onehand', single);
    onehandZone.hidden = !single;
    pcHints.hidden = single;
    moveZone.hidden = swipeZone.hidden = joyBase.hidden = single;
    for (const btn of buttons.values()) {
      if (btn !== burstButton) btn.hidden = single && !['net', 'feint'].includes(btn.dataset.shot);
    }
  }

  function triggerHaptic(kind) {
    if (!config.haptics || typeof navigator === 'undefined' ||
        typeof navigator.vibrate !== 'function' || !Object.prototype.hasOwnProperty.call(HAPTICS, kind)) return;
    try { navigator.vibrate(HAPTICS[kind]); } catch (_) { /* 部分浏览器禁止震动 */ }
  }

  // 由主循环确认命中后调用 triggerHaptic，避免提前输入或空挥时重复震动。
  function dispatchShot(shotType) {
    if (buttons.get(shotType)?.disabled) return;
    if (!visible) return;
    cancelPendingSmash();
    if (phase === 'serve' && typeof onServe === 'function') {
      if (shotType) onServe(shotType);
      else onServe();
    } else if (shotType && typeof onShot === 'function') {
      onShot(shotType);
    }
  }

  function cancelPendingSmash() {
    if (pendingSmash === null) return;
    clearTimeout(pendingSmash);
    pendingSmash = null;
  }

  // 仅满能时等待第二次按下，避免第一次普通重杀抢先消耗击球机会。
  function pressShotButton(type, time) {
    if (type !== 'smash' || !burstReady) {
      dispatchShot(type);
      return;
    }
    if (pendingSmash !== null) {
      if (time - smashTime <= DOUBLE_SMASH_MS) {
        dispatchShot('burst');
        return;
      }
      dispatchShot('smash');
    }
    smashTime = time;
    pendingSmash = setTimeout(() => dispatchShot('smash'), DOUBLE_SMASH_MS);
  }

  function resetJoystick() {
    joyPointerId = null;
    joyX = 0;
    joyZ = 0;
    const base = gesture ? ring : joyBase;
    const knob = gesture ? thumb : joyKnob;
    gesture = null;
    base.classList.remove('is-active', 'is-floating', 'is-swipe');
    base.style.left = base.style.right = base.style.top = base.style.bottom = '';
    knob.style.transform = 'translate(0px, 0px)';
  }

  function updateJoyFromPointer(clientX, clientY) {
    const dx = clientX - joyOriginX;
    const dy = clientY - joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, joyRadius);
    const nx = dist > 0.001 ? (dx / dist) * clamped : 0;
    const ny = dist > 0.001 ? (dy / dist) * clamped : 0;
    joyX = nx / joyRadius;
    joyZ = ny / joyRadius; // 屏幕向下为 +z（靠近己方）
    const knob = gesture ? thumb : joyKnob;
    knob.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
  }

  function startJoystick(e) {
    const rect = joyBase.getBoundingClientRect();
    const size = rect.width || 108;
    const insideBase = rect.width > 0 &&
      e.clientX >= rect.left && e.clientX <= rect.right &&
      e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (insideBase) {
      joyOriginX = rect.left + rect.width / 2;
      joyOriginY = rect.top + rect.height / 2;
      joyRadius = Math.max(30, rect.width * 0.38);
    } else {
      joyOriginX = e.clientX;
      joyOriginY = e.clientY;
      joyRadius = Math.max(46, size * 0.38);
      joyBase.classList.add('is-floating');
      joyBase.style.right = joyBase.style.bottom = 'auto';
      joyBase.style.left = `${Math.max(8, Math.min(window.innerWidth - size - 8, e.clientX - size / 2))}px`;
      joyBase.style.top = `${Math.max(56, Math.min(window.innerHeight - size - 8, e.clientY - size / 2))}px`;
    }
    joyBase.classList.add('is-active');
  }

  function onMovePointerDown(e) {
    const zone = e.currentTarget;
    if (!visible || zone.hidden || joyPointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    joyPointerId = e.pointerId;
    if (zone === onehandZone) {
      joyOriginX = e.clientX;
      joyOriginY = e.clientY;
      joyRadius = Math.max(40, (ring.offsetWidth || 104) * 0.38);
      const start = { x: joyOriginX, y: joyOriginY, time: e.timeStamp };
      gesture = { start, samples: [start], travel: 0, consumed: false };
      const bounds = zone.getBoundingClientRect();
      const size = ring.offsetWidth;
      ring.classList.add('is-active', 'is-floating');
      ring.style.left = `${joyOriginX - bounds.left - size / 2}px`;
      ring.style.top = `${joyOriginY - bounds.top - size / 2}px`;
    } else {
      startJoystick(e);
    }
    try { zone.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    updateJoyFromPointer(e.clientX, e.clientY);
  }

  // 从最近的采样点向前找，慢速走位后也能用末段短促划动出拍。
  function trackGesture(e) {
    const { samples } = gesture;
    const point = { x: e.clientX, y: e.clientY, time: e.timeStamp };
    const last = samples[samples.length - 1];
    gesture.travel += Math.hypot(point.x - last.x, point.y - last.y);
    while (samples.length && point.time - samples[0].time > FLICK_WINDOW_MS) samples.shift();
    samples.push(point);
    for (let i = samples.length - 2; i >= 0; i--) {
      const dx = point.x - samples[i].x;
      const dy = point.y - samples[i].y;
      const dist = Math.hypot(dx, dy);
      if (dist >= 32 && dist >= FLICK_SPEED * (point.time - samples[i].time)) {
        const shot = onehandShot(dx, dy);
        if (shot) return shot;
      }
    }
    return null;
  }

  function onMovePointerMove(e) {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoyFromPointer(e.clientX, e.clientY);
    if (gesture && !gesture.consumed) {
      const shot = trackGesture(e);
      if (shot) {
        gesture.consumed = true;
        ring.classList.add('is-swipe');
        dispatchShot(shot);
      }
    }
  }

  function onMovePointerUp(e) {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    let shot = null;
    let tap = false;
    if (e.type === 'pointerup' && gesture && !gesture.consumed) {
      const { start } = gesture;
      shot = trackGesture(e) || onehandShot(e.clientX - start.x, e.clientY - start.y);
      tap = e.timeStamp - start.time < 220 && gesture.travel < 18;
    }
    resetJoystick();
    if (shot) dispatchShot(shot);
    else if (tap && phase === 'serve') dispatchShot();
    else if (tap && phase === 'rally') {
      dispatchShot(perfect || parry ? 'smash' : 'drop');
    }
  }

  function classifySwipe(dx, dy) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (ay > ax * 1.2) return dy > 0 ? 'smash' : 'clear';
    if (ax > ay * 1.2) return 'drive';
    return dy > 0 ? 'drop' : 'clear';
  }

  function onSwipeDown(e) {
    if (!visible || swipeZone.hidden || swipePointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    swipePointerId = e.pointerId;
    swipeStartX = e.clientX;
    swipeStartY = e.clientY;
    swipeStartTime = performance.now();
    swipeConsumed = false;
    try { swipeZone.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  }

  function onSwipeMove(e) {
    if (e.pointerId !== swipePointerId || swipeConsumed) return;
    const dx = e.clientX - swipeStartX;
    const dy = e.clientY - swipeStartY;
    const dist = Math.hypot(dx, dy);
    const elapsed = performance.now() - swipeStartTime;
    if (dist >= 38 && elapsed <= 500) {
      swipeConsumed = true;
      dispatchShot(classifySwipe(dx, dy));
    }
  }

  function onSwipeUp(e) {
    if (e.pointerId !== swipePointerId) return;
    if (e.type === 'pointerup' && !swipeConsumed) {
      const dx = e.clientX - swipeStartX;
      const dy = e.clientY - swipeStartY;
      const dist = Math.hypot(dx, dy);
      const elapsed = performance.now() - swipeStartTime;
      if (dist >= 34 && elapsed <= 500) {
        dispatchShot(classifySwipe(dx, dy));
      }
    }
    swipePointerId = null;
    swipeConsumed = false;
  }

  function makeButtonHandlers(type, btn) {
    return {
      down(e) {
        if (!visible || btn.hidden) return;
        e.preventDefault();
        e.stopPropagation();
        activeButtonPointers.set(e.pointerId, type);
        btn.classList.add('is-pressed');
        try { btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        pressShotButton(type, e.timeStamp);
      },
      up(e) {
        if (activeButtonPointers.get(e.pointerId) !== type) return;
        e.preventDefault();
        e.stopPropagation();
        activeButtonPointers.delete(e.pointerId);
        btn.classList.remove('is-pressed');
      }
    };
  }

  const buttonCleanup = [];
  for (const [type, btn] of buttons) {
    const handlers = makeButtonHandlers(type, btn);
    btn.addEventListener('pointerdown', handlers.down);
    btn.addEventListener('pointerup', handlers.up);
    btn.addEventListener('pointercancel', handlers.up);
    btn.addEventListener('lostpointercapture', handlers.up);
    // 指针按下时已出拍，只补充键盘和程序触发的 click。
    const onClick = (e) => {
      if (!visible || btn.hidden || e.detail > 0 || activeButtonPointers.size > 0) return;
      e.preventDefault();
      e.stopPropagation();
      pressShotButton(type, e.timeStamp);
    };
    btn.addEventListener('click', onClick);
    buttonCleanup.push(() => {
      btn.removeEventListener('pointerdown', handlers.down);
      btn.removeEventListener('pointerup', handlers.up);
      btn.removeEventListener('pointercancel', handlers.up);
      btn.removeEventListener('lostpointercapture', handlers.up);
      btn.removeEventListener('click', onClick);
    });
  }

  function isTextInputFocused() {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' || el.isContentEditable);
  }

  function skipReplay(e) {
    if (!isReplaying?.()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    resetPointers();
    onSkipReplay?.();
  }

  function onReplayKeyDown(e) {
    if (e.code === 'Space' || e.key === ' ' || e.code === 'Escape' || e.key === 'Escape') {
      skipReplay(e);
    }
  }

  function onKeyDown(e) {
    if (!visible || isTextInputFocused()) return;
    if (e.repeat) return;
    const key = e.key || e.code?.replace(/^(Key|Digit)/, '');
    if (key === 'v' || key === 'V') {
      onCameraCycle?.();
      return;
    }
    if (/^[1-4]$/.test(key)) {
      onCameraSelect?.(CAMERA_MODES[Number(key) - 1]);
      return;
    }
    if (MOVE_KEYS[e.code]) {
      keysDown.add(e.code);
      e.preventDefault();
      return;
    }
    const shot = KEY_TO_SHOT[e.code];
    // B 键在对拉中直接请求必杀，能量不足时由比赛逻辑处理回退。
    if (shot === 'burst' && phase !== 'rally') return;
    if (shot) {
      e.preventDefault();
      dispatchShot(shot);
      const btn = buttons.get(shot);
      if (btn) {
        btn.classList.add('is-pressed');
        setTimeout(() => btn.classList.remove('is-pressed'), 110);
      }
    }
  }

  function onKeyUp(e) {
    keysDown.delete(e.code);
  }

  function resetPointers() {
    cancelPendingSmash();
    activeButtonPointers.clear();
    for (const btn of buttons.values()) btn.classList.remove('is-pressed');
    swipePointerId = null;
    resetJoystick();
  }

  function onBlur() {
    keysDown.clear();
    resetPointers();
  }

  applySettings(settings ?? {});
  for (const zone of [moveZone, onehandZone]) {
    zone.addEventListener('pointerdown', onMovePointerDown);
    zone.addEventListener('pointermove', onMovePointerMove);
    zone.addEventListener('pointerup', onMovePointerUp);
    zone.addEventListener('pointercancel', onMovePointerUp);
    zone.addEventListener('lostpointercapture', onMovePointerUp);
  }
  swipeZone.addEventListener('pointerdown', onSwipeDown);
  swipeZone.addEventListener('pointermove', onSwipeMove);
  swipeZone.addEventListener('pointerup', onSwipeUp);
  swipeZone.addEventListener('pointercancel', onSwipeUp);
  swipeZone.addEventListener('lostpointercapture', onSwipeUp);
  // 捕获阶段先于弹窗和画布上方的触控区处理回放输入。
  window.addEventListener('keydown', onReplayKeyDown, true);
  root.addEventListener('pointerdown', skipReplay, true);
  canvas?.addEventListener('pointerdown', skipReplay, true);
  canvas?.addEventListener('click', skipReplay, true);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    applySettings,
    triggerHaptic,
    getSettings() { return { ...config }; },
    getMoveVector() {
      let x = joyX * config.joySensitivity;
      let z = joyZ * config.joySensitivity;
      const joyMag = Math.hypot(x, z);
      if (joyMag > 1) { x /= joyMag; z /= joyMag; }
      if (!keysDown.size) return { x, z };
      for (const code of keysDown) {
        const dir = MOVE_KEYS[code];
        if (dir) { x += dir[0]; z += dir[1]; }
      }
      const mag = Math.hypot(x, z);
      if (mag > 1) { x /= mag; z /= mag; }
      return { x, z };
    },
    setFeintCooldown(ratio) {
      const btn = buttons.get('feint');
      const remaining = Math.ceil(Math.min(1, Math.max(0, Number(ratio) || 0)) * 100);
      if (remaining === Number(btn.dataset.remaining)) return;
      btn.dataset.remaining = String(remaining);
      btn.disabled = remaining > 0;
      btn.classList.toggle('is-cooldown', btn.disabled);
      btn.style.setProperty('--remaining', remaining + '%');
    },
    updateHitWindowUI(hitWindow, currentPhase, myServe, extra = {}) {
      phase = currentPhase || 'rally';
      const ready = currentPhase === 'rally' && extra?.energy >= 100;
      if (ready !== burstReady) {
        burstReady = ready;
        burstButton.hidden = !ready;
        burstButton.classList.toggle('is-burst-ready', ready);
        if (!ready) cancelPendingSmash();
      }
      perfect = !!(hitWindow && hitWindow.isPerfectWindow);
      parry = !!(hitWindow && hitWindow.isParryWindow);
      const canHit = !!(hitWindow && hitWindow.canHit);
      for (const target of timingTargets) {
        target.classList.toggle('is-hit-ready', canHit);
        target.classList.toggle('is-timing-perfect', perfect);
        target.classList.toggle('is-timing-parry', parry);
      }
      const label = phase === 'serve' && myServe ? '发球' : '重杀';
      if (smashLabel && smashLabel.textContent !== label) smashLabel.textContent = label;
    },
    setVisible(value) {
      visible = !!value;
      root.hidden = !visible;
      if (!visible) onBlur();
    },
    dispose() {
      visible = false;
      onBlur();
      for (const zone of [moveZone, onehandZone]) {
        zone.removeEventListener('pointerdown', onMovePointerDown);
        zone.removeEventListener('pointermove', onMovePointerMove);
        zone.removeEventListener('pointerup', onMovePointerUp);
        zone.removeEventListener('pointercancel', onMovePointerUp);
        zone.removeEventListener('lostpointercapture', onMovePointerUp);
      }
      swipeZone.removeEventListener('pointerdown', onSwipeDown);
      swipeZone.removeEventListener('pointermove', onSwipeMove);
      swipeZone.removeEventListener('pointerup', onSwipeUp);
      swipeZone.removeEventListener('pointercancel', onSwipeUp);
      swipeZone.removeEventListener('lostpointercapture', onSwipeUp);
      window.removeEventListener('keydown', onReplayKeyDown, true);
      root.removeEventListener('pointerdown', skipReplay, true);
      canvas?.removeEventListener('pointerdown', skipReplay, true);
      canvas?.removeEventListener('click', skipReplay, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      for (const fn of buttonCleanup) fn();
      if (root.parentNode) root.parentNode.removeChild(root);
    }
  };
}
