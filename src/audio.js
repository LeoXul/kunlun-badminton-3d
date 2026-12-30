// 纯 Web Audio API 合成音效，无外部音频资源
const SHOT_PROFILES = {
  clear: { pitch: 1260, bright: 4200, decay: 0.14, body: 540, gain: 0.40 },
  drive: { pitch: 1010, bright: 3500, decay: 0.095, body: 440, gain: 0.44 },
  drop:  { pitch: 760,  bright: 2400, decay: 0.075, body: 330, gain: 0.34 },
  smash: { pitch: 1640, bright: 5600, decay: 0.11, body: 200, gain: 0.56 },
  serve: { pitch: 910,  bright: 2900, decay: 0.085, body: 380, gain: 0.35 }
};

const MUTE_KEY = 'shuttle-blade-muted';

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (_) { /* ignore */ }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.85;
      master.connect(ctx.destination);
    } catch (_) {
      ctx = null;
    }
    return ctx;
  }

  function ready() {
    const c = ensureContext();
    if (!c || muted) return null;
    if (c.state === 'suspended') c.resume().catch(() => {});
    return c;
  }

  function noiseBuffer(c, duration) {
    const len = Math.max(1, Math.floor(c.sampleRate * duration));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function tone(c, opts) {
    const {
      freq, endFreq = freq, start = c.currentTime, duration = 0.1,
      gain = 0.2, type = 'sine', attack = 0.003
    } = opts;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), start);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function noise(c, opts) {
    const {
      start = c.currentTime, duration = 0.08, gain = 0.2,
      filter = 'bandpass', freq = 2000, endFreq = freq, q = 1.2, attack = 0.002
    } = opts;
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c, duration + 0.02);
    const biquad = c.createBiquadFilter();
    biquad.type = filter;
    biquad.Q.value = q;
    biquad.frequency.setValueAtTime(Math.max(30, freq), start);
    if (endFreq !== freq) biquad.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), start + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(biquad).connect(g).connect(master);
    src.start(start);
    src.stop(start + duration + 0.02);
  }

  function parseQuality(raw) {
    let value = 0.5;
    let perfect = false;
    let parry = false;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      value = Math.max(0, Math.min(1.3, raw));
      perfect = value >= 0.88;
      parry = value >= 1.15;
    } else if (typeof raw === 'string') {
      parry = raw === 'parry';
      perfect = raw === 'perfect' || parry;
      value = parry ? 1.2 : perfect ? 1.0 : 0.5;
    } else if (raw && typeof raw === 'object') {
      value = typeof raw.value === 'number' ? raw.value : 0.5;
      perfect = !!raw.perfect || value >= 0.88;
      parry = !!raw.parry || value >= 1.15;
    }
    return { value, perfect, parry };
  }

  function playHit(shotType, quality) {
    const c = ready();
    if (!c) return;
    const p = SHOT_PROFILES[shotType] || SHOT_PROFILES.drive;
    const q = parseQuality(quality);
    const t = c.currentTime;
    const boost = 1 + Math.min(0.35, q.value * 0.28);
    const bright = p.bright * (1 + q.value * 0.35);

    // 清脆羽线击球瞬态：窄带噪声 + 高频谐波
    noise(c, { start: t, duration: 0.045 + p.decay * 0.25, gain: 0.34 * p.gain * boost, filter: 'bandpass', freq: bright, endFreq: bright * 0.55, q: 1.6 });
    noise(c, { start: t, duration: 0.022, gain: 0.24 * p.gain, filter: 'highpass', freq: bright * 0.9, q: 0.7 });
    tone(c, { freq: p.pitch * boost, endFreq: p.pitch * 0.74, start: t, duration: p.decay, gain: 0.22 * p.gain, type: 'triangle' });
    tone(c, { freq: p.pitch * 2.02 * boost, endFreq: p.pitch * 1.65, start: t, duration: p.decay * 0.62, gain: 0.10 * p.gain, type: 'sine' });
    // 拍面低频共鸣
    tone(c, { freq: p.body, endFreq: p.body * 0.62, start: t, duration: p.decay * 0.9, gain: 0.18 * p.gain, type: 'sine' });

    if (shotType === 'smash' && q.perfect && !q.parry) {
      // 完美重杀：爆破风声 + 低频冲击
      noise(c, { start: t, duration: 0.32, gain: 0.42, filter: 'bandpass', freq: 3200, endFreq: 420, q: 0.8, attack: 0.008 });
      noise(c, { start: t + 0.01, duration: 0.22, gain: 0.22, filter: 'highpass', freq: 1400, endFreq: 600, q: 0.6 });
      tone(c, { freq: 130, endFreq: 44, start: t, duration: 0.26, gain: 0.5, type: 'sine', attack: 0.004 });
      tone(c, { freq: 2100, endFreq: 2900, start: t + 0.015, duration: 0.2, gain: 0.08, type: 'sine' });
    }

    if (q.parry) {
      // 极限弹反：金属清鸣（非谐波泛音簇）
      const partials = [1860, 2940, 4430, 6180];
      partials.forEach((f, i) => {
        tone(c, {
          freq: f, endFreq: f * 0.985, start: t + 0.002 * i,
          duration: 0.52 - i * 0.07, gain: 0.115 - i * 0.02, type: 'sine', attack: 0.002
        });
      });
      noise(c, { start: t, duration: 0.22, gain: 0.28, filter: 'highpass', freq: 2600, q: 0.9 });
    }
  }

  function playNet() {
    const c = ready();
    if (!c) return;
    const t = c.currentTime;
    // 触网闷响
    noise(c, { start: t, duration: 0.16, gain: 0.34, filter: 'lowpass', freq: 320, endFreq: 150, q: 0.9 });
    tone(c, { freq: 148, endFreq: 68, start: t, duration: 0.15, gain: 0.32, type: 'sine' });
    tone(c, { freq: 240, endFreq: 120, start: t, duration: 0.08, gain: 0.1, type: 'triangle' });
  }

  function playWhistle() {
    const c = ready();
    if (!c) return;
    const t = c.currentTime;
    const dur = 0.42;
    // 裁判哨：双频哨音 + 气流颤音
    [2440, 2590].forEach((f, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const lfo = c.createOscillator();
      const lfoGain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * 0.97, t);
      osc.frequency.linearRampToValueAtTime(f, t + 0.06);
      osc.frequency.setValueAtTime(f, t + dur - 0.08);
      osc.frequency.linearRampToValueAtTime(f * 0.94, t + dur);

      lfo.type = 'sine';
      lfo.frequency.value = 27 + i * 3;
      lfoGain.gain.value = 0.055;
      lfo.connect(lfoGain).connect(g.gain);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.025);
      g.gain.setValueAtTime(0.14, t + dur - 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(g).connect(master);
      osc.start(t);
      lfo.start(t);
      osc.stop(t + dur + 0.02);
      lfo.stop(t + dur + 0.02);
    });
    noise(c, { start: t, duration: dur, gain: 0.055, filter: 'bandpass', freq: 2500, q: 2.5 });
  }

  function playScore(isMine) {
    const c = ready();
    if (!c) return;
    const t = c.currentTime;
    const notes = isMine ? [784, 1047, 1319] : [587, 466];
    notes.forEach((f, i) => {
      tone(c, {
        freq: f, start: t + i * 0.075, duration: 0.24,
        gain: isMine ? 0.14 : 0.10, type: 'triangle', attack: 0.006
      });
      tone(c, {
        freq: f * 2, start: t + i * 0.075, duration: 0.16,
        gain: 0.04, type: 'sine', attack: 0.004
      });
    });
  }

  function playCheer() {
    const c = ready();
    if (!c) return;
    const t = c.currentTime;
    // 观众欢呼声浪 + 掌声脉冲
    noise(c, { start: t, duration: 1.7, gain: 0.24, filter: 'bandpass', freq: 700, endFreq: 1350, q: 0.55, attack: 0.28 });
    noise(c, { start: t + 0.15, duration: 1.35, gain: 0.12, filter: 'highpass', freq: 1800, q: 0.7, attack: 0.2 });
    [330, 392, 494, 587].forEach((f, i) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      const lfo = c.createOscillator();
      const lfoGain = c.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.92, t + 0.05 * i);
      osc.frequency.linearRampToValueAtTime(f * 1.08, t + 0.9);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      lfo.frequency.value = 5.5 + i;
      lfoGain.gain.value = 0.018;
      lfo.connect(lfoGain).connect(g.gain);
      g.gain.setValueAtTime(0.0001, t + 0.05 * i);
      g.gain.linearRampToValueAtTime(0.028, t + 0.35 + 0.05 * i);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.65);
      osc.connect(lp).connect(g).connect(master);
      osc.start(t + 0.05 * i);
      lfo.start(t + 0.05 * i);
      osc.stop(t + 1.68);
      lfo.stop(t + 1.68);
    });
    for (let i = 0; i < 10; i++) {
      noise(c, {
        start: t + 0.12 + i * 0.13 + Math.random() * 0.04,
        duration: 0.045, gain: 0.09 + Math.random() * 0.05,
        filter: 'bandpass', freq: 1800 + Math.random() * 1800, q: 0.8
      });
    }
  }

  return {
    unlock() {
      const c = ensureContext();
      if (!c) return;
      if (c.state === 'suspended') c.resume().catch(() => {});
      // 首次手势解锁：极短静音脉冲
      const osc = c.createOscillator();
      const g = c.createGain();
      g.gain.value = 0.0001;
      osc.connect(g).connect(master);
      osc.start();
      osc.stop(c.currentTime + 0.01);
    },
    playHit,
    playNet,
    playWhistle,
    playScore,
    playCheer,
    setMuted(value) {
      muted = !!value;
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.01);
      try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (_) { /* ignore */ }
    },
    isMuted() { return muted; }
  };
}
