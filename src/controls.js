// 双端操控：手机竖屏虚拟摇杆 + 3+1 击球键 + 右半区划屏；PC 键鼠
const SHOT_BUTTONS = [
  { type: 'clear', label: '高远', key: 'J' },
  { type: 'drive', label: '平抽', key: 'K' },
  { type: 'drop', label: '劈吊', key: 'L' },
  { type: 'smash', label: '重杀', key: 'SPACE' }
];

const KEY_TO_SHOT = {
  KeyJ: 'clear',
  KeyK: 'drive',
  KeyL: 'drop',
  Space: 'smash'
};

const MOVE_KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0]
};

export function createControls({ canvas, onShot, onServe } = {}) {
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

  const pcHints = document.createElement('div');
  pcHints.className = 'pc-hints';
  pcHints.textContent = 'WASD / 方向键 走位 · J 高远 · K 平抽 · L 劈吊 · Space 重杀/发球';

  root.appendChild(moveZone);
  root.appendChild(swipeZone);
  root.appendChild(joyBase);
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

  host.appendChild(root);

  let visible = false;
  let phase = 'serve';
  let isMyServe = true;
  let joyPointerId = null;
  let joyOriginX = 0;
  let joyOriginY = 0;
  let joyRadius = 44;
  let joyFloating = false;
  let joyX = 0;
  let joyZ = 0;
  const keysDown = new Set();
  let swipePointerId = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeStartTime = 0;
  let swipeConsumed = false;
  const activeButtonPointers = new Map();

  function dispatchShot(shotType) {
    if (!visible || !shotType) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(12); } catch (_) { /* ignore */ }
    }
    if (phase === 'serve' && typeof onServe === 'function') {
      onServe(shotType);
    } else if (typeof onShot === 'function') {
      onShot(shotType);
    }
  }

  function resetJoystick() {
    joyPointerId = null;
    joyX = 0;
    joyZ = 0;
    joyFloating = false;
    joyBase.classList.remove('is-active', 'is-floating');
    joyBase.style.left = '';
    joyBase.style.top = '';
    joyBase.style.bottom = '';
    joyKnob.style.transform = 'translate(0px, 0px)';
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
    joyKnob.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
  }

  function onMovePointerDown(e) {
    if (!visible || joyPointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    joyPointerId = e.pointerId;
    const rect = joyBase.getBoundingClientRect();
    const insideBase = rect.width > 0 &&
      e.clientX >= rect.left && e.clientX <= rect.right &&
      e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (insideBase) {
      joyFloating = false;
      joyOriginX = rect.left + rect.width / 2;
      joyOriginY = rect.top + rect.height / 2;
      joyRadius = Math.max(30, rect.width * 0.38);
      joyBase.classList.remove('is-floating');
      joyBase.style.left = '';
      joyBase.style.top = '';
      joyBase.style.bottom = '';
    } else {
      joyFloating = true;
      joyOriginX = e.clientX;
      joyOriginY = e.clientY;
      joyRadius = 46;
      const size = joyBase.getBoundingClientRect().width || 108;
      joyBase.classList.add('is-floating');
      joyBase.style.left = `${Math.max(8, Math.min(window.innerWidth - size - 8, e.clientX - size / 2))}px`;
      joyBase.style.top = `${Math.max(56, Math.min(window.innerHeight - size - 8, e.clientY - size / 2))}px`;
      joyBase.style.bottom = 'auto';
    }
    joyBase.classList.add('is-active');
    try { moveZone.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    updateJoyFromPointer(e.clientX, e.clientY);
  }

  function onMovePointerMove(e) {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    updateJoyFromPointer(e.clientX, e.clientY);
  }

  function onMovePointerUp(e) {
    if (e.pointerId !== joyPointerId) return;
    e.preventDefault();
    resetJoystick();
  }

  function classifySwipe(dx, dy) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (ay > ax * 1.2) return dy > 0 ? 'smash' : 'clear';
    if (ax > ay * 1.2) return 'drive';
    return dy > 0 ? 'drop' : 'clear';
  }

  function onSwipeDown(e) {
    if (!visible || swipePointerId !== null) return;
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
    if (!swipeConsumed) {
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
        if (!visible) return;
        e.preventDefault();
        e.stopPropagation();
        activeButtonPointers.set(e.pointerId, type);
        btn.classList.add('is-pressed');
        try { btn.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        dispatchShot(type);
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
    // 兼容仅支持 click 的自动化点击
    const onClick = (e) => {
      if (!visible || activeButtonPointers.size > 0) return;
      e.preventDefault();
      e.stopPropagation();
      dispatchShot(type);
    };
    btn.addEventListener('click', onClick);
    buttonCleanup.push(() => {
      btn.removeEventListener('pointerdown', handlers.down);
      btn.removeEventListener('pointerup', handlers.up);
      btn.removeEventListener('pointercancel', handlers.up);
      btn.removeEventListener('click', onClick);
    });
  }

  function isTextInputFocused() {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  function onKeyDown(e) {
    if (!visible || isTextInputFocused()) return;
    if (e.repeat) return;
    if (MOVE_KEYS[e.code]) {
      keysDown.add(e.code);
      e.preventDefault();
      return;
    }
    const shot = KEY_TO_SHOT[e.code];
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

  function onBlur() {
    keysDown.clear();
    activeButtonPointers.clear();
    swipePointerId = null;
    resetJoystick();
  }

  moveZone.addEventListener('pointerdown', onMovePointerDown);
  moveZone.addEventListener('pointermove', onMovePointerMove);
  moveZone.addEventListener('pointerup', onMovePointerUp);
  moveZone.addEventListener('pointercancel', onMovePointerUp);
  swipeZone.addEventListener('pointerdown', onSwipeDown);
  swipeZone.addEventListener('pointermove', onSwipeMove);
  swipeZone.addEventListener('pointerup', onSwipeUp);
  swipeZone.addEventListener('pointercancel', onSwipeUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    getMoveVector() {
      let x = joyX;
      let z = joyZ;
      for (const code of keysDown) {
        const dir = MOVE_KEYS[code];
        if (dir) { x += dir[0]; z += dir[1]; }
      }
      const mag = Math.hypot(x, z);
      if (mag > 1) { x /= mag; z /= mag; }
      return { x, z };
    },
    updateHitWindowUI(hitWindow, currentPhase, myServe) {
      phase = currentPhase || 'rally';
      isMyServe = !!myServe;
      const perfect = !!(hitWindow && hitWindow.isPerfectWindow);
      const parry = !!(hitWindow && hitWindow.isParryWindow);
      const canHit = !!(hitWindow && hitWindow.canHit);
      const main = buttons.get('smash');
      if (main) {
        main.classList.toggle('is-hit-ready', canHit);
        main.classList.toggle('is-timing-perfect', perfect);
        main.classList.toggle('is-timing-parry', parry);
        const label = main.querySelector('.shot-label');
        if (label) label.textContent = (phase === 'serve' && isMyServe) ? '发球' : '重杀';
      }
    },
    setVisible(value) {
      visible = !!value;
      root.hidden = !visible;
      if (!visible) onBlur();
    },
    dispose() {
      moveZone.removeEventListener('pointerdown', onMovePointerDown);
      moveZone.removeEventListener('pointermove', onMovePointerMove);
      moveZone.removeEventListener('pointerup', onMovePointerUp);
      moveZone.removeEventListener('pointercancel', onMovePointerUp);
      swipeZone.removeEventListener('pointerdown', onSwipeDown);
      swipeZone.removeEventListener('pointermove', onSwipeMove);
      swipeZone.removeEventListener('pointerup', onSwipeUp);
      swipeZone.removeEventListener('pointercancel', onSwipeUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      for (const fn of buttonCleanup) fn();
      if (root.parentNode) root.parentNode.removeChild(root);
    }
  };
}
