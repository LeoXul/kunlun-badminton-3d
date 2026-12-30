// Wire coordinates always use p1's view. Callers play from the near side.
export function getRoomFromUrl() {
  const roomId = new URLSearchParams(location.search).get('room')?.trim().toUpperCase();
  return /^[A-HJ-NP-Z2-9]{6}$/.test(roomId) ? roomId : '';
}

export function buildRoomInviteUrl(roomId) {
  const url = new URL(location.href);
  url.searchParams.set('room', roomId.trim().toUpperCase());
  return url.href;
}

const sideFields = new Set(['side', 'server', 'scorer', 'winner', 'lastHitter', 'hitter']);
const axes = new Set(['x', 'z', 'vx', 'vz']);

function mirror(value, key) {
  if (axes.has(key) && typeof value === 'number') return -value;
  if (sideFields.has(key)) {
    if (value === 'near') return 'far';
    if (value === 'far') return 'near';
  }
  if (Array.isArray(value)) return value.map(item => mirror(item));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([field, item]) => [
    field === 'near' ? 'far' : field === 'far' ? 'near' : field,
    mirror(item, field),
  ]));
}

export function createNetClient(callbacks = {}) {
  let socket = null;
  let connecting = null;
  let pingTimer;
  let pingMs = null;
  let roomId = null;
  let role = null;
  let rallyId = null;
  let lastPos = -Infinity;
  let entry = null;

  function resetRoom() {
    roomId = role = rallyId = null;
    entry = null;
    lastPos = -Infinity;
  }

  function send(type, data = {}) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    const fields = role === 'p2' ? mirror(data) : data;
    socket.send(JSON.stringify({ ...fields, type }));
    return true;
  }

  function receive(event) {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      callbacks.onError?.('无法解析服务器消息');
      return;
    }
    if (msg.type === 'match_start') {
      if (!entry && !roomId) {
        // A human match can race with cancelMatch while the reply is in flight.
        send('leave_room');
        return;
      }
      resetRoom();
      roomId = msg.roomId;
      role = msg.role;
    }
    if (role === 'p2') msg = mirror(msg);
    switch (msg.type) {
      case 'room_created':
        if (entry?.type !== 'create_room') return;
        entry = null;
        roomId = msg.roomId;
        role = 'p1';
        callbacks.onRoomCreated?.(msg);
        break;
      case 'match_start':
        rallyId = msg.rallyId;
        callbacks.onMatchStart?.(msg);
        break;
      case 'match_ai':
        if (entry?.type !== 'quick_match') return;
        resetRoom();
        callbacks.onMatchAI?.(msg);
        break;
      case 'peer_pos': if (roomId) callbacks.onPeerPos?.(msg); break;
      case 'peer_hit': if (roomId) callbacks.onPeerHit?.(msg); break;
      case 'score_update':
        if (roomId !== msg.roomId) return;
        rallyId = msg.rallyId;
        callbacks.onScoreUpdate?.(msg);
        break;
      case 'peer_left':
        if (roomId !== msg.roomId) return;
        resetRoom();
        callbacks.onPeerLeft?.(msg);
        break;
      case 'pong':
        pingMs = Math.max(0, Math.round(performance.now() - msg.t));
        callbacks.onPing?.(pingMs);
        break;
      case 'error': callbacks.onError?.(msg.message, msg); break;
    }
  }

  function resetConnection() {
    clearInterval(pingTimer);
    socket = connecting = pingMs = null;
    resetRoom();
  }

  function connect() {
    if (socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (connecting) return connecting;
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${location.host}/ws`);
    socket = ws;
    connecting = new Promise((resolve, reject) => {
      ws.onopen = () => {
        if (socket !== ws) return;
        connecting = null;
        pingTimer = setInterval(() => send('ping', { t: performance.now() }), 2000);
        resolve();
        callbacks.onConnected?.();
      };
      ws.onmessage = event => {
        if (socket === ws) receive(event);
      };
      ws.onerror = () => {
        if (socket === ws) callbacks.onError?.('网络连接失败');
      };
      ws.onclose = event => {
        reject(new Error('连接已关闭'));
        if (socket !== ws) return;
        resetConnection();
        callbacks.onDisconnected?.(event);
      };
    });
    return connecting;
  }

  function disconnect() {
    if (!socket) return;
    const ws = socket;
    resetConnection();
    ws.close();
    callbacks.onDisconnected?.();
  }

  function enter(type, nickname, id) {
    const data = typeof nickname === 'object' ? { ...nickname } : { nickname };
    if (id != null) data.roomId = id.trim().toUpperCase();
    const request = { type };
    entry = request;
    if (socket?.readyState === WebSocket.OPEN) return send(type, data);
    return connect().then(() => entry === request && send(type, data), () => false);
  }

  return {
    connect,
    disconnect,
    createRoom: nickname => enter('create_room', nickname),
    joinRoom: (id, nickname) => enter('join_room', nickname, id),
    quickMatch: nickname => enter('quick_match', nickname),
    cancelMatch() {
      if (entry?.type === 'quick_match') entry = null;
      return send('cancel_match');
    },
    sendPos(player, z, vx = 0, vz = 0) {
      const now = performance.now();
      if (now - lastPos < 50) return false;
      const pos = typeof player === 'number' ? { x: player, z, vx, vz } : player;
      if (!send('pos', pos)) return false;
      lastPos = now;
      return true;
    },
    sendHit: hit => send('hit', { ...hit, rallyId }),
    sendPointClaim(claim, reason) {
      const data = typeof claim === 'string' ? { scorer: claim, reason } : claim;
      return send('point_claim', { rallyId, ...data });
    },
    requestRematch: () => send('rematch'),
    leaveRoom() {
      send('leave_room');
      resetRoom();
    },
    getStatus: () => ({
      connected: socket?.readyState === WebSocket.OPEN,
      roomId, role, rallyId, pingMs,
    }),
  };
}
