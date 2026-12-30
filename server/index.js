import { randomInt, randomUUID } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { createMatchState, resolvePoint, SHOT_TYPES } from '../shared/physics.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIME = new Map([
  ['.html', 'text/html'], ['.css', 'text/css'], ['.js', 'text/javascript'],
  ['.mjs', 'text/javascript'], ['.json', 'application/json'],
  ['.svg', 'image/svg+xml'], ['.png', 'image/png'],
]);

async function serveHttp(req, res, getStats) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  }
  let path;
  try {
    path = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    return res.writeHead(400).end();
  }
  if (path === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ ok: true, runtime: 'node', version: '1.5', ...getStats() }));
  }
  if (path === '/') path = '/index.html';
  const mime = MIME.get(extname(path));
  const isPublic = /^\/(index\.html|styles\.css|(src|shared|vendor)\/.+)$/.test(path);
  if (!mime || !isPublic || /[\\\0]/.test(path) || path.split('/').some(part => part.startsWith('.'))) {
    return res.writeHead(404).end();
  }
  try {
    const file = join(ROOT, path);
    // Do not allow a symlink in a public directory to expose other files.
    if (await realpath(file) !== file) return res.writeHead(404).end();
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': mime.startsWith('text/') ? mime + '; charset=utf-8' : mime,
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    res.writeHead(['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES'].includes(error.code) ? 404 : 500).end();
  }
}

const LATE_PLAY_GRACE_MS = 1500;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_NAMES = ['小林爱挑球', '羽球阿哲', '晚风穿堂', '橙子同学', '周末打球吗', '网前小许', '林间飞羽', '阿远不熬夜'];
const DIFFICULTIES = ['rookie', 'club', 'provincial', 'master'];
const EMOTES = new Set(['nice', 'steady', 'again', 'fire']);
const pick = list => list[randomInt(list.length)];
const nickname = name => typeof name === 'string' && name.trim() ? name.trim().slice(0, 24) : '球友';

function send(player, type, fields = {}) {
  if (player?.ws?.readyState === WebSocket.OPEN) {
    if (player.ws.bufferedAmount > 1024 * 1024) return player.ws.terminate();
    player.ws.send(JSON.stringify({ ...fields, type }));
  }
}

function sendSpectators(room, type, fields) {
  for (const spectator of room.spectators) send(spectator, type, fields);
}

function sendPlayers(room, type, fields) {
  send(room.p1, type, fields);
  send(room.p2, type, fields);
}

function opponentOf(room, player) {
  return player === room.p1 ? room.p2 : room.p1;
}

function relay(room, player, type, fields) {
  send(opponentOf(room, player), type, fields);
  sendSpectators(room, type, fields);
}

function notifyCount(room) {
  sendPlayers(room, 'spectator_count', { roomId: room.id, count: room.spectators.size });
}

function fail(player, code, message) {
  send(player, 'error', { code, message });
}

function snapshot(room) {
  const { score, server, phase, winner } = room.match;
  return { roomId: room.id, rallyId: room.rallyId, score, server, phase, winner, matchOver: !!winner };
}

function spectatorSnapshot(room) {
  return {
    ...snapshot(room), p1Name: room.p1?.name || '房主', p2Name: room.p2?.name || '等待加入',
    spectatorCount: room.spectators.size,
  };
}

function playerSnapshot(room, player) {
  const opponent = opponentOf(room, player);
  return {
    ...snapshot(room), role: player === room.p1 ? 'p1' : 'p2', playerToken: player.playerToken,
    opponent: opponent.name, opponentName: opponent.name, spectatorCount: room.spectators.size,
  };
}

function beginMatch(room) {
  room.match = createMatchState();
  room.lastHitter = null;
  room.rematch.clear();
  for (const player of [room.p1, room.p2]) {
    send(player, 'match_start', playerSnapshot(room, player));
  }
  sendSpectators(room, 'match_start', spectatorSnapshot(room));
}

function timestamps(msg) {
  return { t: Number.isFinite(msg.t) ? msg.t : undefined, serverTime: Date.now() };
}

function validPos({ x, z, vx = 0, vz = 0 }) {
  return [x, z, vx, vz].every(Number.isFinite);
}

function validLanding(landing) {
  return landing.hitNet === true || (Number.isFinite(landing.landPos?.x) && Number.isFinite(landing.landPos?.z));
}

function isRallyMessage(msg) {
  if (msg.type === 'pos') return validPos(msg);
  if (msg.type === 'hit') return validHit(msg);
  if (msg.type !== 'point_claim') return false;
  const landing = msg.landingResult;
  return landing ? validLanding(landing) : msg.scorer === 'near' || msg.scorer === 'far';
}

function validHit(msg) {
  if (!SHOT_TYPES.includes(msg.shotType)) return false;
  // Only scalar metadata and numeric vectors may be forwarded to another browser.
  return Object.entries(msg).every(([key, value]) => {
    if (key === 'pos' || key === 'vel') {
      return value && typeof value === 'object' && !Array.isArray(value)
        && Object.values(value).every(Number.isFinite);
    }
    return value == null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value);
  });
}

function clearClaim(room) {
  clearTimeout(room.pendingClaim?.timer);
  room.pendingClaim = null;
}

function claimPoint(room, player, msg) {
  if (!room.lastHitter) return;
  if (room.pendingClaim) {
    if (room.pendingClaim.player !== player) awardPoint(room, room.pendingClaim.msg);
    return;
  }
  const landing = msg.landingResult;
  if (!landing) return awardPoint(room, msg);
  if (!validLanding(landing)) {
    return fail(player, 'BAD_LANDING', '无效落点');
  }
  // The remote simulation starts later. Give it time to finish the same
  // landing before announcing point_over, without depending on a second claim.
  room.pendingClaim = { player, msg, timer: setTimeout(() => awardPoint(room, msg), 150) };
}

function awardPoint(room, msg) {
  clearClaim(room);
  const match = room.match;
  const landing = msg.landingResult;
  let scorer = msg.scorer;
  let reason = typeof msg.reason === 'string' ? msg.reason.slice(0, 64) : '';
  if (landing) {
    const result = resolvePoint(match, landing, { lastHitter: room.lastHitter });
    scorer = result.scorer;
    reason = result.reason;
  } else {
    if (scorer !== 'near' && scorer !== 'far') return;
    const points = ++match.score[scorer];
    const other = match.score[scorer === 'near' ? 'far' : 'near'];
    match.server = scorer;
    if (points >= match.maxScore || (points >= match.winScore && points - other >= 2)) {
      match.winner = scorer;
    }
    match.phase = match.winner ? 'match_over' : 'point_over';
  }
  room.lastHitter = null;
  room.rallyId++;
  const update = { ...snapshot(room), scorer, reason };
  sendPlayers(room, 'score_update', update);
  sendSpectators(room, 'score_update', update);
}

export function createGameServer(options = {}) {
  const timeout = Number(options.matchAiTimeoutMs ?? process.env.MATCH_AI_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 2147483647) {
    throw new RangeError('MATCH_AI_TIMEOUT_MS 必须是有效的非负毫秒数');
  }
  const reconnectGraceMs = Number(options.reconnectGraceMs ?? 15000);
  if (!Number.isInteger(reconnectGraceMs) || reconnectGraceMs < 0 || reconnectGraceMs > 2147483647) {
    throw new RangeError('reconnectGraceMs 必须是有效的非负毫秒数');
  }
  const rooms = new Map();
  const queue = new Set();
  const getStats = () => ({ connections: wss.clients.size, rooms: rooms.size, waiting: queue.size });
  const server = createServer((req, res) => serveHttp(req, res, getStats));
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('error', error => console.error('WebSocket server:', error.message));
  // TCP may not report a phone losing its network. WebSocket control frames
  // also work when the browser pauses the page's JavaScript ping timer.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 30000);
  heartbeat.unref();

  function seatPlayer(room, role, player) {
    room[role] = player;
    player.room = room;
    player.playerToken = randomUUID();
  }

  function createRoom(p1, p2 = null) {
    let id;
    do {
      id = Array.from({ length: 6 }, () => pick(ALPHABET)).join('');
    } while (rooms.has(id));
    const room = { id, rallyId: 1, rematch: new Set(), spectators: new Set() };
    rooms.set(id, room);
    seatPlayer(room, 'p1', p1);
    if (p2) {
      seatPlayer(room, 'p2', p2);
      beginMatch(room);
    } else {
      // Spectators can request a snapshot before the second player arrives.
      room.match = createMatchState();
      send(p1, 'room_created', { roomId: id, role: 'p1', playerToken: p1.playerToken });
    }
  }

  function cancel(player) {
    queue.delete(player);
    clearTimeout(player.timer);
    player.timer = null;
  }

  function destroyRoom(room, leaver, reason) {
    clearClaim(room);
    rooms.delete(room.id);
    if (leaver) {
      if (room.p2) opponentOf(room, leaver).latePlayUntil = Date.now() + LATE_PLAY_GRACE_MS;
      relay(room, leaver, 'peer_left', { roomId: room.id, reason });
    }
    for (const player of [room.p1, room.p2]) {
      if (!player) continue;
      clearTimeout(player.reconnectTimer);
      player.reconnectTimer = null;
      player.room = null;
      player.playerToken = null;
    }
    for (const spectator of room.spectators) spectator.room = null;
    room.spectators.clear();
  }

  function leave(player, disconnected = false) {
    cancel(player);
    const room = player.room;
    if (!room) return;
    if (room.spectators.delete(player)) {
      player.room = null;
      return notifyCount(room);
    }
    if (disconnected && room.p2 && !room.match.winner) {
      player.ws = null;
      player.reconnectTimer = setTimeout(() => {
        destroyRoom(room, player, 'disconnect_timeout');
      }, reconnectGraceMs);
      return relay(room, player, 'peer_reconnecting', { roomId: room.id, graceMs: reconnectGraceMs });
    }
    destroyRoom(room, player);
  }

  function reconnect(room, connection, token) {
    const seat = [room.p1, room.p2].find(p => p?.reconnectTimer && p.playerToken === token);
    if (!seat) return fail(connection, 'BAD_TOKEN', '重连凭证无效或席位未断线');
    clearTimeout(seat.reconnectTimer);
    seat.reconnectTimer = null;
    // Keep the same player object for any pending point claim.
    seat.ws = connection.ws;
    seat.ws.player = seat;
    send(seat, 'match_reconnected', playerSnapshot(room, seat));
    relay(room, seat, 'peer_reconnected', { roomId: room.id });
  }

  function quickMatch(player) {
    if (queue.has(player)) return;
    for (const peer of queue) {
      cancel(peer);
      if (peer.ws.readyState === WebSocket.OPEN) return createRoom(peer, player);
    }
    queue.add(player);
    player.timer = setTimeout(() => {
      cancel(player);
      const name = pick(AI_NAMES);
      send(player, 'match_ai', { nickname: name, opponent: name, opponentName: name, difficulty: pick(DIFFICULTIES) });
    }, timeout);
  }

  function handle(player, msg) {
    const room = player.room;
    // Rally frames can cross peer_left. The client's leave_room or next command ends the grace period.
    if (player.latePlayUntil && msg.type !== 'ping') {
      if (!room && Date.now() < player.latePlayUntil && isRallyMessage(msg)) return;
      player.latePlayUntil = 0;
    }
    switch (msg.type) {
      case 'ping': return send(player, 'pong', timestamps(msg));
      case 'leave_room': return leave(player);
      case 'cancel_match': return cancel(player);
      case 'create_room':
      case 'join_room':
      case 'spectate_room':
      case 'reconnect_room':
      case 'quick_match': {
        if (room) return fail(player, 'IN_ROOM', '请先离开当前房间');
        player.name = nickname(msg.nickname ?? msg.name);
        if (msg.type === 'quick_match') return quickMatch(player);
        cancel(player);
        if (msg.type === 'create_room') return createRoom(player);
        const id = typeof msg.roomId === 'string' ? msg.roomId.trim().toUpperCase() : '';
        const target = rooms.get(id);
        if (!target) return fail(player, 'NO_ROOM', '房间不存在');
        if (msg.type === 'reconnect_room') return reconnect(target, player, msg.playerToken);
        if (msg.type === 'spectate_room') {
          if (target.spectators.size >= 20) return fail(player, 'SPECTATORS_FULL', '观战人数已满');
          player.room = target;
          target.spectators.add(player);
          send(player, 'spectate_joined', spectatorSnapshot(target));
          return notifyCount(target);
        }
        if (target.p2) return fail(player, 'ROOM_FULL', '房间已满');
        seatPlayer(target, 'p2', player);
        return beginMatch(target);
      }
    }
    if (room?.spectators.has(player)) return fail(player, 'SPECTATOR_ONLY', '观战者不能操作对局');
    if (!room?.p2) return fail(player, 'NO_MATCH', '尚未开始对战');
    const peer = opponentOf(room, player);
    const role = player === room.p1 ? 'p1' : 'p2';
    const side = role === 'p1' ? 'near' : 'far';
    if (msg.type === 'emote') {
      if (!EMOTES.has(msg.emote)) return;
      return relay(room, player, 'emote', { emote: msg.emote, side, fromName: player.name });
    }
    if (msg.type === 'rematch') {
      if (!room.match.winner || room.rematch.has(player)) return;
      room.rematch.add(player);
      if (room.rematch.size === 2) return beginMatch(room);
      return send(peer, 'rematch_requested', { roomId: room.id, by: role });
    }
    if (peer.reconnectTimer || room.match.winner || (msg.rallyId != null && msg.rallyId !== room.rallyId)) return;
    switch (msg.type) {
      case 'pos': {
        if (!validPos(msg)) return fail(player, 'BAD_POS', '无效坐标');
        const { x, z, vx = 0, vz = 0 } = msg;
        const position = { x, z, vx, vz, ...timestamps(msg) };
        send(peer, 'peer_pos', position);
        return sendSpectators(room, 'peer_pos', { ...position, side });
      }
      case 'hit': {
        if (!validHit(msg)) return fail(player, 'BAD_HIT', '无效击球');
        if ((msg.isServe || msg.shotType === 'serve') && (room.lastHitter || room.match.server !== side)) {
          return fail(player, 'BAD_SERVE', '当前没有发球权');
        }
        clearClaim(room);
        room.match.phase = 'rally';
        room.lastHitter = side;
        const shot = { ...msg, side, rallyId: room.rallyId, ...timestamps(msg) };
        delete shot.playerToken;
        return relay(room, player, 'peer_hit', shot);
      }
      case 'point_claim': return claimPoint(room, player, msg);
      default: fail(player, 'UNKNOWN_TYPE', '未知消息类型');
    }
  }

  wss.on('connection', ws => {
    ws.player = { ws, room: null, timer: null };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (data, binary) => {
      const player = ws.player;
      let msg;
      try {
        if (!binary) msg = JSON.parse(data.toString());
      } catch {
        return fail(player, 'BAD_MESSAGE', '无效 JSON');
      }
      if (typeof msg?.type !== 'string') return fail(player, 'BAD_MESSAGE', '缺少消息类型');
      handle(player, msg);
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => leave(ws.player, true));
  });

  function start(port = Number(process.env.PORT || 8780), host = '0.0.0.0') {
    return new Promise((resolveStart, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolveStart(server.address());
      });
    });
  }

  let closing;
  function close() {
    if (!closing) {
      clearInterval(heartbeat);
      for (const player of queue) cancel(player);
      for (const room of rooms.values()) destroyRoom(room);
      for (const ws of wss.clients) ws.terminate();
      closing = Promise.all([
        new Promise(done => wss.close(done)),
        new Promise(done => server.close(done)),
      ]).then(() => {});
    }
    return closing;
  }

  return { server, wss, start, close, getStats };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const game = createGameServer();
  const address = await game.start();
  console.log(`羽刃服务已启动 http://${address.address}:${address.port}`);
  process.once('SIGTERM', game.close);
  process.once('SIGINT', game.close);
}
