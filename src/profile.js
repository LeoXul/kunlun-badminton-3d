// 生涯档案、选手/球拍数据与扩展模式常量（纯离线 localStorage）
const STORAGE_KEY = 'shuttle_blade_profile_v1';
const STAT_KEYS = ['moveSpeedScale', 'powerScale', 'netControlScale', 'staminaDrainScale', 'techniqueScale', 'deceptionScale', 'backhandScale'];

export const CHARACTERS = [
  { id: 'xulei', name: '徐磊', featured: true, title: '全能战神', desc: '攻守一体，技巧拉满，爆发与变速兼备', primaryColor: 0x0f172a, accentColor: 0xf59e0b, badge: '磊',
    handedness: 'right', attrs: { power: 91, speed: 90, stamina: 90, technique: 94 } },
  { id: 'lindan', name: '林丹', title: '超级丹 · 左手', desc: '左手持拍，极致力控变速与拉吊突击', primaryColor: 0xb91c1c, accentColor: 0x111827, badge: '丹',
    handedness: 'left', attrs: { power: 95, speed: 89, stamina: 92, technique: 96 } },
  { id: 'leechongwei', name: '李宗伟', title: '大马拿督', desc: '极致步伐速度，暴力起跳杀与灵动网前', primaryColor: 0x18181b, accentColor: 0xfacc15, badge: '伟',
    handedness: 'right', attrs: { power: 92, speed: 98, stamina: 91, technique: 93 } },
  { id: 'linfeng', name: '林风', title: '均衡全能', desc: '攻守均衡，节奏稳定', primaryColor: 0x2563eb, accentColor: 0x38bdf8, badge: '风',
    handedness: 'right', attrs: { power: 82, speed: 84, stamina: 86, technique: 83 } },
  { id: 'leizhen', name: '雷震', title: '重炮杀球', desc: '重杀威力更猛', primaryColor: 0xdc2626, accentColor: 0xfbbf24, badge: '雷',
    handedness: 'right', attrs: { power: 94, speed: 78, stamina: 80, technique: 76 } },
  { id: 'qingyu',  name: '轻羽', title: '极速跑位', desc: '步法敏捷，体力耐打', primaryColor: 0x059669, accentColor: 0x34d399, badge: '羽',
    handedness: 'right', attrs: { power: 76, speed: 93, stamina: 95, technique: 82 } },
  { id: 'bailu',   name: '白鹭', title: '控网大师', desc: '网前劈吊犀利刁钻', primaryColor: 0x7c3aed, accentColor: 0xe879f9, badge: '鹭',
    handedness: 'right', attrs: { power: 75, speed: 83, stamina: 84, technique: 93 } },
].map(character => {
  const { power, speed, stamina, technique } = character.attrs;
  const scale = value => 1 + (value - 80) * 0.004;
  return { ...character, stats: {
    moveSpeedScale: scale(speed),
    powerScale: scale(power),
    staminaDrainScale: 1 - (stamina - 80) * 0.005,
    netControlScale: scale(technique),
    techniqueScale: scale(technique),
    deceptionScale: scale(0.8 * technique + 0.2 * speed),
    backhandScale: scale(0.85 * technique + 0.15 * power),
  } };
});

export const RACKETS = [
  { id: 'carbon', name: '碳素标准拍', desc: '均衡顺手', accentColor: 0x38bdf8, stats: { moveSpeedScale: 1.00, powerScale: 1.00, netControlScale: 1.00, staminaDrainScale: 1.00 } },
  { id: 'heavy',  name: '重头进攻拍', desc: '扣杀加力', accentColor: 0xf59e0b, stats: { moveSpeedScale: 0.98, powerScale: 1.04, netControlScale: 0.99, staminaDrainScale: 1.03 } },
  { id: 'aero',   name: '破风速挥拍', desc: '灵动省力', accentColor: 0x10b981, stats: { moveSpeedScale: 1.03, powerScale: 0.99, netControlScale: 1.00, staminaDrainScale: 0.95 } },
  { id: 'flex',   name: '柔韧控网拍', desc: '网前细腻', accentColor: 0xa855f7, stats: { moveSpeedScale: 1.00, powerScale: 0.99, netControlScale: 1.04, staminaDrainScale: 0.98 } }
];

export const RANKS = [
  { id: 'bronze', name: '青铜', minPoints: 0, color: '#cd7f32' },
  { id: 'silver', name: '白银', minPoints: 120, color: '#cbd5e1' },
  { id: 'gold', name: '黄金', minPoints: 300, color: '#fbbf24' },
  { id: 'platinum', name: '铂金', minPoints: 550, color: '#38bdf8' },
  { id: 'grandmaster', name: '羽刃宗师', minPoints: 900, color: '#f43f5e' }
];

export const TOURNAMENT_ROUNDS = [
  { index: 0, id: 'qf', name: '八强赛', difficulty: 'club', opponentName: '林社长', opponentColor: 0xe11d48 },
  { index: 1, id: 'sf', name: '半决赛', difficulty: 'provincial', opponentName: '省队周锐', opponentColor: 0xd97706 },
  { index: 2, id: 'final', name: '总决赛', difficulty: 'master', opponentName: '宗师冷锋', opponentColor: 0x7c3aed }
];

function toNonNegativeInt(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.floor(num));
}

function normalizeDateKey(value) {
  if (typeof value !== 'string') return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : null;
}

function createDefaultProfile() {
  return {
    characterId: 'xulei',
    teammateId: 'lindan',
    racketId: 'carbon',
    rankPoints: 0,
    wins: 0,
    losses: 0,
    currentStreak: 0,
    bestStreak: 0,
    totalPerfects: 0,
    totalParries: 0,
    longestRally: 0,
    tournamentTitles: 0,
    bestTrainingStreak: 0,
    dailyCompletedDate: null
  };
}

function normalizeProfile(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return {
    characterId: CHARACTERS.some((c) => c.id === source.characterId) ? source.characterId : 'xulei',
    teammateId: CHARACTERS.some(c => c.id === source.teammateId) ? source.teammateId : 'lindan',
    racketId: RACKETS.some((r) => r.id === source.racketId) ? source.racketId : 'carbon',
    rankPoints: toNonNegativeInt(source.rankPoints),
    wins: toNonNegativeInt(source.wins),
    losses: toNonNegativeInt(source.losses),
    currentStreak: toNonNegativeInt(source.currentStreak),
    bestStreak: toNonNegativeInt(source.bestStreak),
    totalPerfects: toNonNegativeInt(source.totalPerfects),
    totalParries: toNonNegativeInt(source.totalParries),
    longestRally: toNonNegativeInt(source.longestRally),
    tournamentTitles: toNonNegativeInt(source.tournamentTitles),
    bestTrainingStreak: toNonNegativeInt(source.bestTrainingStreak),
    dailyCompletedDate: normalizeDateKey(source.dailyCompletedDate)
  };
}

function readRaw() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

function writeRaw(profile) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // 无痕模式或存储不可用时静默降级为内存态
  }
}

export function getRankForPoints(points) {
  try {
    const value = toNonNegativeInt(points);
    let rank = RANKS[0];
    for (const item of RANKS) {
      if (value >= item.minPoints) rank = item;
    }
    return rank;
  } catch {
    return RANKS[0];
  }
}

export function getDailySeed(date = new Date()) {
  try {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const dateKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let hash = 2166136261;
    for (let i = 0; i < dateKey.length; i += 1) {
      hash ^= dateKey.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return { dateKey, seed: hash >>> 0 };
  } catch {
    return { dateKey: '1970-01-01', seed: 0 };
  }
}

export function getCharacterById(id) {
  try {
    return CHARACTERS.find((item) => item.id === id) || CHARACTERS[0];
  } catch {
    return CHARACTERS[0];
  }
}

export function getRacketById(id) {
  try {
    return RACKETS.find((item) => item.id === id) || RACKETS[0];
  } catch {
    return RACKETS[0];
  }
}

export function getCombinedLoadoutStats(characterId, racketId) {
  const character = getCharacterById(characterId);
  const racket = getRacketById(racketId);
  const combined = {};
  for (const key of STAT_KEYS) {
    combined[key] = Number((character.stats[key] * (racket.stats[key] ?? 1)).toFixed(4));
  }
  return { ...combined, attrs: { ...character.attrs }, handedness: character.handedness, character };
}

export function loadProfile() {
  try {
    return normalizeProfile(readRaw());
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile) {
  try {
    const next = normalizeProfile(profile);
    writeRaw(next);
    return next;
  } catch {
    return createDefaultProfile();
  }
}

export function setLoadout(characterId, racketId, teammateId) {
  try {
    const profile = loadProfile();
    if (CHARACTERS.some((item) => item.id === characterId)) profile.characterId = characterId;
    if (CHARACTERS.some(c => c.id === teammateId)) profile.teammateId = teammateId;
    if (RACKETS.some((item) => item.id === racketId)) profile.racketId = racketId;
    return saveProfile(profile);
  } catch {
    return createDefaultProfile();
  }
}

export function recordMatchResult(summary = {}) {
  try {
    const s = summary && typeof summary === 'object' ? summary : {};
    const profile = loadProfile();
    const won = Boolean(s.won);
    const perfects = toNonNegativeInt(s.perfects);
    const parries = toNonNegativeInt(s.parries);
    const longestRally = toNonNegativeInt(s.longestRally);

    let delta = 0;
    if (won) {
      const bonus = Math.min(perfects, 8) * 2 + Math.min(parries, 8) * 3 + Math.min(longestRally, 20) * 0.5;
      delta = Math.min(65, Math.max(40, Math.round(40 + bonus)));
      profile.wins += 1;
      profile.currentStreak += 1;
      profile.bestStreak = Math.max(profile.bestStreak, profile.currentStreak);
    } else {
      delta = -15;
      profile.losses += 1;
      profile.currentStreak = 0;
    }
    if (s.tournamentWon) {
      delta += 80;
      profile.tournamentTitles += 1;
    }
    profile.rankPoints = Math.max(0, profile.rankPoints + delta);
    profile.totalPerfects += perfects;
    profile.totalParries += parries;
    profile.longestRally = Math.max(profile.longestRally, longestRally);

    if (s.trainingStreak != null) {
      profile.bestTrainingStreak = Math.max(profile.bestTrainingStreak, toNonNegativeInt(s.trainingStreak));
    }
    if (won && (s.mode === 'daily' || normalizeDateKey(s.dailyDateKey))) {
      profile.dailyCompletedDate = normalizeDateKey(s.dailyDateKey) || getDailySeed().dateKey;
    }
    return saveProfile(profile);
  } catch {
    return createDefaultProfile();
  }
}
