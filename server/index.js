import { randomInt } from 'node:crypto';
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
    return res.end(JSON.stringify({ ok: true, ...getStats() }));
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

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_NAMES = ['小林爱挑球', '羽球阿哲', '晚风穿堂', '橙子同学', '周末打球吗', '网前小许', '林间飞羽', '阿远不熬夜'];
const DIFFICULTIES = ['rookie', 'club', 'provincial', 'master'];
const pick = list => list[randomInt(list.length)];
const nickname = name => typeof name === 'string' && name.trim() ? name.trim().slice(0, 24) : '球友';

function send(player, type, fields = {}) {
  if (player.ws.readyState === WebSocket.OPEN) {
    if (player.ws.bufferedAmount > 1024 * 1024) return player.ws.terminate();
    player.ws.send(JSON.stringify({ ...fields, type }));
  }
}

function fail(player, code, message) {
  send(player, 'error', { code, message });
}

function snapshot(room) {
  const { score, server, phase, winner } = room.match;
  return { roomId: room.id, rallyId: room.rallyId, score, server, phase, winner, matchOver: !!winner };
}

function beginMatch(room) {
  room.match = createMatchState();
  room.lastHitter = null;
  room.rematch.clear();
  for (const player of [room.p1, room.p2]) {
    const opponent = player === room.p1 ? room.p2 : room.p1;
    send(player, 'match_start', {
      ...snapshot(room), role: player === room.p1 ? 'p1' : 'p2',
      opponent: opponent.name, opponentName: opponent.name,
    });
  }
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
  if (landing.hitNet !== true && !(Number.isFinite(landing.landPos?.x) && Number.isFinite(landing.landPos.z))) {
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
  send(room.p1, 'score_update', update);
  send(room.p2, 'score_update', update);
}

export function createGameServer(options = {}) {
  const timeout = Number(options.matchAiTimeoutMs ?? process.env.MATCH_AI_TIMEOUT_MS ?? 8000);
  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 2147483647) {
    throw new RangeError('MATCH_AI_TIMEOUT_MS 必须是有效的非负毫秒数');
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

  function createRoom(p1, p2 = null) {
    let id;
    do {
      id = Array.from({ length: 6 }, () => pick(ALPHABET)).join('');
    } while (rooms.has(id));
    const room = { id, p1, p2, rallyId: 1, rematch: new Set() };
    rooms.set(id, room);
    p1.room = room;
    if (p2) {
      p2.room = room;
      beginMatch(room);
    } else {
      send(p1, 'room_created', { roomId: id, role: 'p1' });
    }
  }

  function cancel(player) {
    queue.delete(player);
    clearTimeout(player.timer);
    player.timer = null;
  }

  function leave(player) {
    cancel(player);
    const room = player.room;
    if (!room) return;
    clearClaim(room);
    rooms.delete(room.id);
    player.room = null;
    const peer = player === room.p1 ? room.p2 : room.p1;
    if (peer) {
      peer.room = null;
      send(peer, 'peer_left', { roomId: room.id });
    }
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
    switch (msg.type) {
      case 'ping': return send(player, 'pong', { t: Number.isFinite(msg.t) ? msg.t : undefined });
      case 'leave_room': return leave(player);
      case 'cancel_match': return cancel(player);
      case 'create_room':
      case 'join_room':
      case 'quick_match': {
        if (room) return fail(player, 'IN_ROOM', '请先离开当前房间');
        player.name = nickname(msg.nickname ?? msg.name);
        if (msg.type === 'quick_match') return quickMatch(player);
        cancel(player);
        if (msg.type === 'create_room') return createRoom(player);
        const id = typeof msg.roomId === 'string' ? msg.roomId.trim().toUpperCase() : '';
        const target = rooms.get(id);
        if (!target) return fail(player, 'NO_ROOM', '房间不存在');
        if (target.p2) return fail(player, 'ROOM_FULL', '房间已满');
        player.room = target;
        target.p2 = player;
        return beginMatch(target);
      }
    }
    if (!room?.p2) return fail(player, 'NO_MATCH', '尚未开始对战');
    const peer = player === room.p1 ? room.p2 : room.p1;
    if (msg.type === 'rematch') {
      if (!room.match.winner) return;
      room.rematch.add(player);
      if (room.rematch.size === 2) beginMatch(room);
      return;
    }
    if (room.match.winner || (msg.rallyId != null && msg.rallyId !== room.rallyId)) return;
    switch (msg.type) {
      case 'pos': {
        const { x, z, vx = 0, vz = 0 } = msg;
        if (![x, z, vx, vz].every(Number.isFinite)) return fail(player, 'BAD_POS', '无效坐标');
        return send(peer, 'peer_pos', { x, z, vx, vz });
      }
      case 'hit': {
        if (!validHit(msg)) return fail(player, 'BAD_HIT', '无效击球');
        const side = player === room.p1 ? 'near' : 'far';
        if ((msg.isServe || msg.shotType === 'serve') && (room.lastHitter || room.match.server !== side)) {
          return fail(player, 'BAD_SERVE', '当前没有发球权');
        }
        clearClaim(room);
        room.match.phase = 'rally';
        room.lastHitter = side;
        return send(peer, 'peer_hit', { ...msg, side: room.lastHitter, rallyId: room.rallyId });
      }
      case 'point_claim': return claimPoint(room, player, msg);
      default: fail(player, 'UNKNOWN_TYPE', '未知消息类型');
    }
  }

  wss.on('connection', ws => {
    const player = { ws, room: null, timer: null };
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (data, binary) => {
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
    ws.on('close', () => leave(player));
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
