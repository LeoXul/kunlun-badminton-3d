// 生涯档案、选手/球拍数据与扩展模式常量（纯离线 localStorage）
const STORAGE_KEY = 'shuttle_blade_profile_v1';
const STAT_KEYS = ['moveSpeedScale', 'powerScale', 'netControlScale', 'staminaDrainScale', 'techniqueScale', 'deceptionScale', 'backhandScale'];

function withStats(character) {
  const { power, speed, stamina, technique } = character.attrs;
  // 低分段缓降，60 分对应原标准手感。专项差异由四维决定。
  const scale = value => 1 + (value - 60) * (value < 60 ? 0.005 : 0.008);
  return { ...character, stats: {
    moveSpeedScale: scale(speed),
    powerScale: scale(power),
    staminaDrainScale: 2 - scale(stamina),
    netControlScale: scale(technique),
    techniqueScale: scale(technique),
    deceptionScale: scale(0.8 * technique + 0.2 * speed),
    backhandScale: scale(0.85 * technique + 0.15 * power),
  } };
}

function player(id, name, title, primaryColor, accentColor, power, speed, stamina, technique, extra) {
  return withStats({ id, name, title, primaryColor, accentColor, badge: name.at(-1),
    handedness: 'right', attrs: { power, speed, stamina, technique }, ...extra });
}

export const CHARACTERS = [
  player('xulei', '徐磊', '重杀型', 0x0f172a, 0xf5bd42, 74, 56, 58, 54, { featured: true, specialty: '重炮跳杀' }),
  player('liyan', '李岩', '全能型', 0x193666, 0xfff1cb, 62, 61, 63, 60, { specialty: '攻守全能' }),
  player('huanglingsheng', '黄玲生', '技巧型', 0x064e3b, 0xeabe54, 52, 58, 56, 75, { specialty: '鬼魅假动作' }),
  player('zhangli', '张力', '敏捷型', 0xff7315, 0x111827, 53, 74, 70, 55, { specialty: '极速覆盖' }),
  player('lindan', '林丹', '拉吊突击', 0xb91c1c, 0x111827, 97, 95, 96, 98, { master: true, handedness: 'left' }),
  player('leechongwei', '李宗伟', '极致变速', 0x18181b, 0xfacc15, 95, 99, 96, 96, { master: true }),
];

export const ATTR_MIN = 40, ATTR_MAX = 99;
export function templateAttrs(id) {
  const template = CHARACTERS.find(c => !c.master && c.id === id);
  if (!template) throw Error('请选择有效流派');
  return { ...template.attrs };
}

const CUSTOM_KEY = 'kunlun_custom_players';
const custom = [];
export const allPlayers = () => [...CHARACTERS, ...custom];

function parseCustom(raw) {
  const template = CHARACTERS.find(c => !c.master && c.id === raw?.templateId);
  const name = typeof raw?.name === 'string' && raw.name.replace(/\s/g, '');
  if (!template || !name || name.length > 12 || !/^custom_[a-z0-9-]+$/.test(raw.id)
      || allPlayers().some(c => c.id === raw.id || c.name === name)) throw Error('请填写不重复的姓名（最多 12 字）');
  const attrs = {};
  for (const key of Object.keys(template.attrs)) {
    const value = raw.attrs?.[key];
    if (!Number.isInteger(value) || value < ATTR_MIN || value > ATTR_MAX) throw Error('属性应为 40 到 99 的整数');
    attrs[key] = value;
  }
  const color = value => Number.isInteger(value) && value >= 0 && value <= 0xffffff;
  return withStats({ id: raw.id, name, badge: Array.from(name).at(-1), templateId: template.id,
    title: template.title, specialty: template.specialty, attrs, handedness: raw.handedness === 'left' ? 'left' : 'right',
    primaryColor: color(raw.primaryColor) ? raw.primaryColor : template.primaryColor,
    accentColor: color(raw.accentColor) ? raw.accentColor : template.accentColor });
}

try {
  for (const raw of JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]')) {
    try { custom.push(parseCustom(raw)); } catch { /* 跳过损坏的单条记录 */ }
  }
} catch { /* 无存储或数据损坏 */ }

export function addCustomPlayer(input) {
  const c = parseCustom({ ...input, id: 'custom_' + crypto.getRandomValues(new Uint32Array(3)).join('-') });
  localStorage.setItem(CUSTOM_KEY, JSON.stringify([...custom, c]));
  custom.push(c);
  return c;
}

export function deleteCustomPlayer(id) {
  const index = custom.findIndex(c => c.id === id);
  if (index < 0) return;
  localStorage.setItem(CUSTOM_KEY, JSON.stringify(custom.filter(c => c.id !== id)));
  custom.splice(index, 1);
  return saveProfile(loadProfile());
}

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

function normalizeEggCounts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([id, count]) =>
    id && !(id in Object.prototype) && Number.isSafeInteger(count) && count > 0));
}

export function getEasterEggCareerStats(profile) {
  const counts = normalizeEggCounts(profile?.easterEggs);
  return { total: Object.values(counts).reduce((sum, count) => sum + count, 0), counts };
}

function createDefaultProfile() {
  return {
    characterId: 'xulei',
    teammateId: 'liyan',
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
    easterEggs: {},
    dailyCompletedDate: null
  };
}

function normalizeProfile(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const characterId = getCharacterById(source.characterId).id;
  const teammate = allPlayers().find(c => c.id === source.teammateId && c.id !== characterId);
  return {
    characterId,
    teammateId: teammate?.id ?? (characterId === 'xulei' ? 'liyan' : 'xulei'),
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
    easterEggs: normalizeEggCounts(source.easterEggs),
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
    return allPlayers().find((item) => item.id === id) || CHARACTERS[0];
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
    if (allPlayers().some((item) => item.id === characterId)) profile.characterId = characterId;
    if (allPlayers().some(c => c.id === teammateId)) profile.teammateId = teammateId;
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

    const counts = normalizeEggCounts(s.easterEggs?.counts ?? s.easterEggs);
    for (const [id, count] of Object.entries(counts)) {
      profile.easterEggs[id] = (profile.easterEggs[id] || 0) + count;
    }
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
