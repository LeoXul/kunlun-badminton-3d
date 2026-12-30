import { DurableObject } from 'cloudflare:workers';
import { createMatchState, resolvePoint, SHOT_TYPES } from '../shared/physics.js';

const VERSION = '2.1';
const RUNTIME = 'cloudflare-workers';
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_SPECTATORS = 20;
const DEFAULT_MATCH_AI_TIMEOUT_MS = 8000;
const CLAIM_DEDUPE_MS = 150;
const LATE_PLAY_GRACE_MS = 1500;
const DEFAULT_RECONNECT_GRACE_MS = 15000;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
const AI_NAMES = [
  '小林爱挑球', '羽球阿哲', '晚风穿堂', '橙子同学',
  '周末打球吗', '网前小许', '林间飞羽', '阿远不熬夜',
];
const DIFFICULTIES = ['rookie', 'club', 'provincial', 'master'];
const VALID_EMOTES = new Set(['nice', 'steady', 'again', 'fire']);
const TEXT_ENCODER = new TextEncoder();

function randomInt(max) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let value;
  do {
    crypto.getRandomValues(buf);
    value = buf[0];
  } while (value >= limit);
  return value % max;
}

function pick(list) {
  return list[randomInt(list.length)];
}

function generateToken(byteLength = 16) {
  if (byteLength === 16 && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function normalizeNickname(name) {
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 24) : '球友';
}

function normalizeRoomId(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function timestamps(msg) {
  return {
    t: Number.isFinite(msg?.t) ? msg.t : undefined,
    serverTime: Date.now(),
  };
}

function isSocketOpen(ws) {
  return Boolean(ws && ws.readyState === 1);
}

function send(target, type, fields = {}) {
  const ws = target?.ws;
  if (!isSocketOpen(ws)) return false;
  try {
    ws.send(JSON.stringify({ ...fields, type }));
    return true;
  } catch {
    return false;
  }
}

function fail(player, code, message) {
  send(player, 'error', { code, message });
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
  if (msg.type !== 'point_claim' && msg.type !== 'point_result') return false;
  const landing = msg.landingResult ?? msg.landing;
  return landing ? validLanding(landing) : msg.scorer === 'near' || msg.scorer === 'far';
}

function validHit(msg) {
  if (!SHOT_TYPES.includes(msg.shotType)) return false;
  return Object.entries(msg).every(([key, value]) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
    if (key === 'pos' || key === 'vel') {
      return Boolean(
        value && typeof value === 'object' && !Array.isArray(value)
        && Object.values(value).every(Number.isFinite)
      );
    }
    return value == null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);
  });
}

function snapshot(room) {
  const { score, server, phase, winner } = room.match;
  return {
    roomId: room.id,
    rallyId: room.rallyId,
    score: { near: score.near, far: score.far },
    server,
    phase,
    winner,
    matchOver: Boolean(winner),
  };
}

function spectatorSnapshot(room) {
  return {
    ...snapshot(room),
    role: 'spectator',
    p1Name: room.p1Name || '房主',
    p2Name: room.p2Name || '等待加入',
    spectatorCount: room.spectators.size,
  };
}

function playerSnapshot(room, role) {
  const oppRole = role === 'p1' ? 'p2' : 'p1';
  const opponentName = oppRole === 'p1' ? room.p1Name : room.p2Name;
  return {
    ...snapshot(room),
    role,
    playerToken: room.tokens[role],
    opponent: opponentName,
    opponentName,
    spectatorCount: room.spectators.size,
  };
}

function parseTimeoutMs(raw, fallback) {
  if (raw == null || raw === '') return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 2147483647 ? parsed : fallback;
}

class BadmintonHubBase extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.players = new Map();
    this.rooms = new Map();
    this.queue = new Set();
    this.scheduledAlarmAt = null;
    this.matchAiTimeoutMs = parseTimeoutMs(env?.MATCH_AI_TIMEOUT_MS, DEFAULT_MATCH_AI_TIMEOUT_MS);
    this.reconnectGraceMs = parseTimeoutMs(env?.RECONNECT_GRACE_MS, DEFAULT_RECONNECT_GRACE_MS);

    try {
      for (const ws of this.ctx.getWebSockets()) {
        this.restorePlayer(ws);
      }
    } catch {
      // Ignore hibernation recovery errors on fresh instances.
    }
  }

  restorePlayer(ws) {
    if (this.players.has(ws)) return this.players.get(ws);
    let att = null;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    const player = {
      id: typeof att?.id === 'string' ? att.id : generateToken(8),
      ws,
      name: normalizeNickname(att?.name),
      room: null,
      role: null,
      token: typeof att?.playerToken === 'string' ? att.playerToken : null,
      spectatingRoom: null,
      queueDeadline: Number.isFinite(att?.queueDeadline) ? att.queueDeadline : null,
    };
    this.players.set(ws, player);
    return player;
  }

  saveAttachment(player) {
    if (!player?.ws) return;
    try {
      player.ws.serializeAttachment({
        id: player.id,
        name: player.name,
        roomId: player.room?.id ?? null,
        role: player.role ?? null,
        playerToken: player.token ?? null,
        spectatingRoomId: player.spectatingRoom?.id ?? null,
        queueDeadline: player.queueDeadline ?? null,
      });
    } catch {
      // Ignore attachment serialization errors on closing sockets.
    }
  }

  async fetch(request) {
    try {
      const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
      if (upgrade !== 'websocket') {
        return new Response('Expected WebSocket upgrade', {
          status: 426,
          headers: { Upgrade: 'websocket' },
        });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);

      const player = {
        id: generateToken(8),
        ws: server,
        name: '球友',
        room: null,
        role: null,
        token: null,
        spectatingRoom: null,
        queueDeadline: null,
      };
      this.players.set(server, player);
      this.saveAttachment(player);

      return new Response(null, { status: 101, webSocket: client });
    } catch {
      return new Response('WebSocket setup failed', { status: 500 });
    }
  }

  async webSocketMessage(ws, message) {
    try {
      const player = this.restorePlayer(ws);
      if (typeof message !== 'string') {
        return fail(player, 'BAD_MESSAGE', '仅支持文本消息');
      }
      if (message.length > MAX_PAYLOAD_BYTES || TEXT_ENCODER.encode(message).byteLength > MAX_PAYLOAD_BYTES) {
        return fail(player, 'BAD_MESSAGE', '消息体积超出限制');
      }
      let msg;
      try {
        msg = JSON.parse(message);
      } catch {
        return fail(player, 'BAD_MESSAGE', '无效 JSON');
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') {
        return fail(player, 'BAD_MESSAGE', '缺少消息类型');
      }
      this.handleMessage(player, msg);
    } catch {
      try {
        const player = this.players.get(ws);
        if (player) fail(player, 'INTERNAL_ERROR', '消息处理异常');
      } catch {
        // Swallow secondary errors to keep DO healthy.
      }
    }
  }

  async webSocketClose(ws, code, reason) {
    try {
      this.handleDisconnect(ws);
    } catch {
      // Ensure cleanup errors never crash the DO.
    }
    try {
      ws.close(typeof code === 'number' ? code : 1000, typeof reason === 'string' ? reason : '');
    } catch {
      // Socket may already be closed.
    }
  }

  async webSocketError(ws) {
    try {
      this.handleDisconnect(ws);
    } catch {
      // Ensure cleanup errors never crash the DO.
    }
    try {
      ws.close(1011, 'WebSocket error');
    } catch {
      // Socket may already be closed.
    }
  }

  async alarm() {
    try {
      this.scheduledAlarmAt = null;
      const now = Date.now();

      for (const player of [...this.queue]) {
        if (player.queueDeadline != null && player.queueDeadline <= now) {
          this.queue.delete(player);
          player.queueDeadline = null;
          this.saveAttachment(player);
          if (isSocketOpen(player.ws)) {
            const name = pick(AI_NAMES);
            send(player, 'match_ai', {
              nickname: name,
              opponent: name,
              opponentName: name,
              difficulty: pick(DIFFICULTIES),
              serverTime: now,
            });
          }
        }
      }

      for (const room of [...this.rooms.values()]) {
        if (room.pendingClaim && room.pendingClaim.deadline <= now) {
          this.awardPoint(room, room.pendingClaim.msg);
        }
      }

      for (const room of [...this.rooms.values()]) {
        const p1Expired = Boolean(room.disconnects.p1 && room.disconnects.p1.deadline <= now);
        const p2Expired = Boolean(room.disconnects.p2 && room.disconnects.p2.deadline <= now);
        if (p1Expired || p2Expired) {
          this.destroyRoom(room, null, 'disconnect_timeout');
        }
      }

      await this.syncAlarm();
    } catch {
      // Never allow alarm handler to throw unhandled errors.
    }
  }

  computeNextDeadline() {
    let min = null;
    const consider = ts => {
      if (Number.isFinite(ts) && (min === null || ts < min)) min = ts;
    };
    for (const player of this.queue) {
      consider(player.queueDeadline);
    }
    for (const room of this.rooms.values()) {
      consider(room.pendingClaim?.deadline);
      consider(room.disconnects.p1?.deadline);
      consider(room.disconnects.p2?.deadline);
    }
    return min;
  }

  syncAlarm() {
    try {
      const next = this.computeNextDeadline();
      if (next === null) {
        if (this.scheduledAlarmAt !== null) {
          this.scheduledAlarmAt = null;
          return this.ctx.storage.deleteAlarm().catch(() => {});
        }
        return Promise.resolve();
      }
      const target = Math.max(Date.now() + 1, next);
      if (this.scheduledAlarmAt !== target) {
        this.scheduledAlarmAt = target;
        return this.ctx.storage.setAlarm(target).catch(() => {});
      }
      return Promise.resolve();
    } catch {
      return Promise.resolve();
    }
  }

  broadcastSpectators(room, type, fields) {
    if (!room?.spectators?.size) return;
    for (const spectator of [...room.spectators]) {
      if (!send(spectator, type, fields) && !isSocketOpen(spectator.ws)) {
        room.spectators.delete(spectator);
        spectator.spectatingRoom = null;
      }
    }
  }

  broadcastSpectatorCount(room) {
    if (!room) return;
    const count = room.spectators.size;
    const payload = {
      roomId: room.id,
      count,
      spectatorCount: count,
      serverTime: Date.now(),
    };
    if (room.p1) send(room.p1, 'spectator_count', payload);
    if (room.p2) send(room.p2, 'spectator_count', payload);
    this.broadcastSpectators(room, 'spectator_count', payload);
  }

  cancelQueue(player) {
    const existed = this.queue.delete(player);
    if (player.queueDeadline !== null) {
      player.queueDeadline = null;
      this.saveAttachment(player);
    }
    if (existed) this.syncAlarm();
  }

  leaveSpectate(player) {
    const room = player.spectatingRoom;
    if (!room) return;
    room.spectators.delete(player);
    player.spectatingRoom = null;
    this.saveAttachment(player);
    if (this.rooms.has(room.id)) {
      this.broadcastSpectatorCount(room);
    }
  }

  clearClaim(room) {
    if (!room?.pendingClaim) return;
    room.pendingClaim = null;
    this.syncAlarm();
  }

  generateRoomId() {
    let id;
    do {
      id = Array.from({ length: 6 }, () => pick(ALPHABET)).join('');
    } while (this.rooms.has(id));
    return id;
  }

  createRoom(p1, p2 = null) {
    const id = this.generateRoomId();
    const p1Token = generateToken();
    const p2Token = p2 ? generateToken() : null;
    const room = {
      id,
      p1,
      p2,
      p1Name: p1.name,
      p2Name: p2 ? p2.name : null,
      tokens: { p1: p1Token, p2: p2Token },
      match: createMatchState(),
      started: Boolean(p2),
      rallyId: 1,
      lastHitter: null,
      rematch: new Set(),
      pendingClaim: null,
      spectators: new Set(),
      disconnects: { p1: null, p2: null },
    };
    this.rooms.set(id, room);

    p1.room = room;
    p1.role = 'p1';
    p1.token = p1Token;
    this.saveAttachment(p1);

    if (p2) {
      p2.room = room;
      p2.role = 'p2';
      p2.token = p2Token;
      this.saveAttachment(p2);
      this.beginMatch(room);
    } else {
      send(p1, 'room_created', {
        roomId: id,
        role: 'p1',
        playerToken: p1Token,
        serverTime: Date.now(),
      });
    }
  }

  beginMatch(room) {
    this.clearClaim(room);
    room.started = true;
    room.match = createMatchState();
    room.lastHitter = null;
    room.rematch.clear();
    const now = Date.now();

    for (const role of ['p1', 'p2']) {
      const player = room[role];
      if (!player) continue;
      send(player, 'match_start', { ...playerSnapshot(room, role), serverTime: now });
    }
    this.broadcastSpectators(room, 'match_start', { ...spectatorSnapshot(room), serverTime: now });
  }

  claimPoint(room, player, msg) {
    if (!room.lastHitter) return;
    if (room.pendingClaim) {
      if (room.pendingClaim.role !== player.role) {
        this.awardPoint(room, room.pendingClaim.msg);
      }
      return;
    }
    const landing = msg.landingResult ?? msg.landing;
    if (!landing) {
      return this.awardPoint(room, msg);
    }
    if (!validLanding(landing)) {
      return fail(player, 'BAD_LANDING', '无效落点');
    }
    room.pendingClaim = {
      role: player.role,
      msg: { ...msg, landingResult: landing },
      deadline: Date.now() + CLAIM_DEDUPE_MS,
    };
    this.syncAlarm();
  }

  awardPoint(room, msg) {
    this.clearClaim(room);
    if (!room.started || !room.lastHitter) return;
    const match = room.match;
    const landing = msg.landingResult ?? msg.landing;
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
    const update = {
      ...snapshot(room),
      scorer,
      reason,
      serverTime: Date.now(),
    };
    if (room.p1) send(room.p1, 'score_update', update);
    if (room.p2) send(room.p2, 'score_update', update);
    this.broadcastSpectators(room, 'score_update', update);
  }

  destroyRoom(room, leavingPlayer = null, reason) {
    if (!room) return;
    this.clearClaim(room);
    this.rooms.delete(room.id);
    const payload = { roomId: room.id, ...(reason ? { reason } : {}), serverTime: Date.now() };

    for (const role of ['p1', 'p2']) {
      const p = room[role];
      if (!p) continue;
      room[role] = null;
      p.room = null;
      p.role = null;
      p.token = null;
      this.saveAttachment(p);
      if (p !== leavingPlayer) {
        if (room.started) p.latePlayUntil = payload.serverTime + LATE_PLAY_GRACE_MS;
        send(p, 'peer_left', payload);
      }
    }

    for (const spectator of [...room.spectators]) {
      spectator.spectatingRoom = null;
      this.saveAttachment(spectator);
      send(spectator, 'peer_left', payload);
    }
    room.spectators.clear();
    room.disconnects.p1 = null;
    room.disconnects.p2 = null;
    this.syncAlarm();
  }

  leaveRoom(player) {
    this.cancelQueue(player);
    if (player.spectatingRoom) {
      this.leaveSpectate(player);
      return;
    }
    if (player.room) {
      this.destroyRoom(player.room, player);
    }
  }

  handleDisconnect(ws) {
    const player = this.players.get(ws);
    this.players.delete(ws);
    if (!player) return;

    this.cancelQueue(player);
    if (player.spectatingRoom) {
      this.leaveSpectate(player);
    }

    const room = player.room;
    if (!room) return;

    const role = player.role;
    player.room = null;
    player.role = null;
    player.token = null;

    if (!role || room[role] !== player) return;
    room[role] = null;

    // Only hold a 15s reconnect window for an active, unfinished match.
    if (!room.started || room.match.winner) {
      this.destroyRoom(room, player);
      return;
    }

    const now = Date.now();
    const deadline = now + this.reconnectGraceMs;
    room.disconnects[role] = {
      role,
      name: player.name,
      token: room.tokens[role],
      deadline,
    };

    const peerRole = role === 'p1' ? 'p2' : 'p1';
    const peer = room[peerRole];
    const notifyPayload = {
      roomId: room.id,
      role,
      side: role === 'p1' ? 'near' : 'far',
      graceMs: this.reconnectGraceMs,
      deadline,
      serverTime: now,
    };
    if (peer) send(peer, 'peer_reconnecting', notifyPayload);
    this.broadcastSpectators(room, 'peer_reconnecting', notifyPayload);
    this.syncAlarm();
  }

  quickMatch(player) {
    if (this.queue.has(player)) return;
    for (const peer of [...this.queue]) {
      this.queue.delete(peer);
      peer.queueDeadline = null;
      this.saveAttachment(peer);
      if (peer !== player && isSocketOpen(peer.ws)) {
        this.syncAlarm();
        return this.createRoom(peer, player);
      }
    }
    player.queueDeadline = Date.now() + this.matchAiTimeoutMs;
    this.queue.add(player);
    this.saveAttachment(player);
    this.syncAlarm();
  }

  handleReconnect(player, msg) {
    if (player.room || player.spectatingRoom) {
      return fail(player, 'IN_ROOM', '请先离开当前房间');
    }
    this.cancelQueue(player);

    const id = normalizeRoomId(msg.roomId);
    const token = typeof (msg.playerToken ?? msg.token) === 'string'
      ? (msg.playerToken ?? msg.token).trim()
      : '';
    const room = this.rooms.get(id);
    if (!room) return fail(player, 'NO_ROOM', '房间不存在');

    let role = null;
    if (token && room.disconnects.p1 && room.tokens.p1 === token) role = 'p1';
    else if (token && room.disconnects.p2 && room.tokens.p2 === token) role = 'p2';
    if (!role) {
      return fail(player, 'BAD_TOKEN', '重连凭证无效或席位未断线');
    }

    room.disconnects[role] = null;
    room[role] = player;
    player.room = room;
    player.role = role;
    player.token = token;
    player.name = role === 'p1' ? room.p1Name : room.p2Name;
    this.saveAttachment(player);
    this.syncAlarm();

    const now = Date.now();
    const peerRole = role === 'p1' ? 'p2' : 'p1';
    const peer = room[peerRole];

    send(player, 'match_reconnected', {
      ...playerSnapshot(room, role),
      peerReconnecting: Boolean(room.disconnects[peerRole]),
      serverTime: now,
    });

    const peerPayload = {
      roomId: room.id,
      role,
      side: role === 'p1' ? 'near' : 'far',
      serverTime: now,
    };
    if (peer) send(peer, 'peer_reconnected', peerPayload);
    this.broadcastSpectators(room, 'peer_reconnected', peerPayload);
  }

  handleSpectate(player, msg) {
    if (player.room || player.spectatingRoom) {
      return fail(player, 'IN_ROOM', '请先离开当前房间');
    }
    this.cancelQueue(player);

    player.name = normalizeNickname(msg.nickname ?? msg.name);
    const id = normalizeRoomId(msg.roomId);
    const room = this.rooms.get(id);
    if (!room) return fail(player, 'NO_ROOM', '房间不存在');
    if (room.spectators.size >= MAX_SPECTATORS) {
      return fail(player, 'SPECTATORS_FULL', '观战人数已满');
    }

    room.spectators.add(player);
    player.spectatingRoom = room;
    this.saveAttachment(player);

    send(player, 'spectate_joined', {
      ...spectatorSnapshot(room),
      serverTime: Date.now(),
    });
    this.broadcastSpectatorCount(room);
  }

  handleMessage(player, msg) {
    const room = player.room;
    // Rally frames can cross peer_left. The client's leave_room or next command ends the grace period.
    if (player.latePlayUntil && msg.type !== 'ping') {
      if (!room && Date.now() < player.latePlayUntil && isRallyMessage(msg)) return;
      player.latePlayUntil = 0;
    }
    switch (msg.type) {
      case 'ping':
        return send(player, 'pong', timestamps(msg));
      case 'leave_room':
        return this.leaveRoom(player);
      case 'cancel_match':
        return this.cancelQueue(player);
      case 'spectate_room':
        return this.handleSpectate(player, msg);
      case 'reconnect_room':
        return this.handleReconnect(player, msg);
      case 'create_room':
      case 'join_room':
      case 'quick_match': {
        if (room || player.spectatingRoom) {
          return fail(player, 'IN_ROOM', '请先离开当前房间');
        }
        player.name = normalizeNickname(msg.nickname ?? msg.name);
        if (msg.type === 'quick_match') return this.quickMatch(player);
        this.cancelQueue(player);
        if (msg.type === 'create_room') return this.createRoom(player);

        const id = normalizeRoomId(msg.roomId);
        const target = this.rooms.get(id);
        if (!target || (!target.p1 && !target.disconnects.p1)) {
          return fail(player, 'NO_ROOM', '房间不存在');
        }
        if (target.p2 || target.disconnects.p2) {
          return fail(player, 'ROOM_FULL', '房间已满');
        }
        const p2Token = generateToken();
        target.p2 = player;
        target.p2Name = player.name;
        target.tokens.p2 = p2Token;
        player.room = target;
        player.role = 'p2';
        player.token = p2Token;
        this.saveAttachment(player);
        return this.beginMatch(target);
      }
    }

    if (player.spectatingRoom) {
      return fail(player, 'SPECTATOR_ONLY', '观战者不能操作对局');
    }
    if (!room?.started) {
      return fail(player, 'NO_MATCH', '尚未开始对战');
    }

    const peerRole = player.role === 'p1' ? 'p2' : 'p1';
    const peer = room[peerRole];
    const side = player.role === 'p1' ? 'near' : 'far';

    if (msg.type === 'emote') {
      const emote = typeof msg.emote === 'string'
        ? msg.emote
        : typeof msg.key === 'string'
          ? msg.key
          : '';
      if (!VALID_EMOTES.has(emote)) return fail(player, 'BAD_EMOTE', '无效表情');
      const payload = {
        roomId: room.id,
        emote,
        key: emote,
        side,
        fromName: player.name,
        serverTime: Date.now(),
      };
      if (peer) send(peer, 'emote', payload);
      this.broadcastSpectators(room, 'emote', payload);
      return;
    }

    if (msg.type === 'rematch') {
      if (!room.match.winner || room.rematch.has(player.role)) return;
      room.rematch.add(player.role);
      if (room.rematch.size === 2 && room.p1 && room.p2) {
        this.beginMatch(room);
      } else if (peer) {
        send(peer, 'rematch_requested', {
          roomId: room.id,
          by: player.role,
          from: side,
          serverTime: Date.now(),
        });
      }
      return;
    }

    if (
      room.disconnects[peerRole]
      || room.match.winner
      || (msg.rallyId != null && msg.rallyId !== room.rallyId)
    ) {
      return;
    }

    switch (msg.type) {
      case 'pos': {
        if (!validPos(msg)) {
          return fail(player, 'BAD_POS', '无效坐标');
        }
        const { x, z, vx = 0, vz = 0 } = msg;
        const payload = { x, z, vx, vz, side, ...timestamps(msg) };
        if (peer) send(peer, 'peer_pos', payload);
        this.broadcastSpectators(room, 'peer_pos', payload);
        return;
      }
      case 'hit': {
        if (!validHit(msg)) return fail(player, 'BAD_HIT', '无效击球');
        if ((msg.isServe || msg.shotType === 'serve') && (room.lastHitter || room.match.server !== side)) {
          return fail(player, 'BAD_SERVE', '当前没有发球权');
        }
        this.clearClaim(room);
        room.match.phase = 'rally';
        room.lastHitter = side;
        const shot = { ...msg, side, rallyId: room.rallyId, ...timestamps(msg) };
        delete shot.playerToken;
        if (peer) send(peer, 'peer_hit', shot);
        this.broadcastSpectators(room, 'peer_hit', shot);
        return;
      }
      case 'point_result':
      case 'point_claim':
        return this.claimPoint(room, player, msg);
      default:
        return fail(player, 'UNKNOWN_TYPE', '未知消息类型');
    }
  }
}

export class BadmintonRoom extends BadmintonHubBase {}

export class Matchmaker extends BadmintonHubBase {}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const method = request.method;

      if (url.pathname === '/health') {
        if (method !== 'GET' && method !== 'HEAD') {
          return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
        }
        const body = JSON.stringify({ ok: true, runtime: RUNTIME, version: VERSION });
        return new Response(method === 'HEAD' ? null : body, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      if (url.pathname === '/ws') {
        if (method !== 'GET') {
          return new Response(null, { status: 405, headers: { Allow: 'GET' } });
        }
        const upgrade = (request.headers.get('Upgrade') || '').toLowerCase();
        if (upgrade !== 'websocket') {
          return new Response('Expected WebSocket upgrade', {
            status: 426,
            headers: { Upgrade: 'websocket' },
          });
        }

        const shard = url.searchParams.get('shard');
        const roomCode = normalizeRoomId(url.searchParams.get('room'));
        if (shard === '1' && ROOM_CODE_RE.test(roomCode) && env?.BADMINTON_ROOM) {
          const stub = env.BADMINTON_ROOM.get(env.BADMINTON_ROOM.idFromName(roomCode));
          return stub.fetch(request);
        }

        if (!env?.MATCHMAKER) {
          return new Response('Matchmaker binding unavailable', { status: 503 });
        }
        const hub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global-hub'));
        return hub.fetch(request);
      }

      if (method !== 'GET' && method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
      }

      if (!env?.ASSETS) {
        return new Response('Static assets binding unavailable', {
          status: 404,
          headers: { 'Cache-Control': 'no-store' },
        });
      }

      const response = await env.ASSETS.fetch(request);
      if (response.status === 404 && url.pathname === '/') {
        const indexRequest = new Request(new URL('/index.html', url), request);
        return env.ASSETS.fetch(indexRequest);
      }
      return response;
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
        status: 500,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
  },
};
