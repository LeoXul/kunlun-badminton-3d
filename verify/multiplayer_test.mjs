import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { readFile } from 'node:fs/promises';
import { request } from 'node:http';
import { Duplex, Transform } from 'node:stream';
import { WebSocket } from 'ws';
import { createGameServer } from '../server/index.js';
import { buildRoomInviteUrl, createNetClient, getRoomFromUrl } from '../src/net.js';

const timeout = 600;
const game = createGameServer({ matchAiTimeoutMs: timeout });
const sockets = new Set();
let origin, endpoint, createConnection;

async function startServer() {
  try {
    const { port } = await game.start(0, '127.0.0.1');
    origin = 'http://127.0.0.1:' + port;
  } catch (error) {
    if (error.code !== 'EPERM' || error.syscall !== 'listen') throw error;
    // Restricted runners can deny all binds. Keep Node's HTTP parser, upgrade
    // handshake and ws framing, replacing only the transport in that case.
    console.warn('监听端口受限 (EPERM)，通过进程内双向流测试 HTTP 和 WebSocket，未覆盖 TCP 监听');
    origin = 'http://localhost';
    createConnection = () => {
      // Deliver frames asynchronously, like TCP, including during close().
      const pipe = () => new Transform({
        transform(chunk, encoding, done) { setImmediate(done, null, chunk); },
      });
      const toClient = pipe(), toServer = pipe();
      game.server.emit('connection', Duplex.from({ readable: toServer, writable: toClient }));
      return Duplex.from({ readable: toClient, writable: toServer });
    };
  }
  endpoint = origin.replace('http:', 'ws:') + '/ws';
}

class TestSocket extends WebSocket {
  constructor(url) {
    super(url, { createConnection });
  }
}

function http(path, method = 'GET') {
  return within(new Promise((resolve, reject) => {
    const req = request(origin, { path, method, createConnection }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, mime: res.headers['content-type'], body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  }), method + ' ' + path);
}

async function within(promise, description) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('等待超时 ' + description)), 4500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function client(name) {
  const ws = new TestSocket(endpoint);
  sockets.add(ws);
  const messages = on(ws, 'message');
  await within(once(ws, 'open'), name + ' 连接');
  function send(type, data = {}) {
    ws.send(JSON.stringify({ ...data, type }));
  }
  // Read in order, so any duplicate update fails the very next assertion.
  async function next(type) {
    const { value } = await within(messages.next(), name + ' ' + type);
    const msg = JSON.parse(value[0].toString());
    assert.equal(msg.type, type, name + ' 预期 ' + type + '，收到 ' + JSON.stringify(msg));
    return msg;
  }
  async function barrier() {
    send('ping', { t: 12345 });
    assert.equal((await next('pong')).t, 12345);
  }
  async function close() {
    const closed = once(ws, 'close');
    ws.close();
    await within(closed, name + ' 断开');
    sockets.delete(ws);
  }
  return { ws, send, next, barrier, close };
}

async function checkHttp() {
  const home = await http('/?room=ABC234');
  assert.equal(home.status, 200);
  assert.match(home.mime, /text\/html/);
  assert.equal(home.body, await readFile(new URL('../index.html', import.meta.url), 'utf8'));
  const health = await http('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(JSON.parse(health.body), { ok: true, connections: 0, rooms: 0, waiting: 0 });
  for (const path of ['/src/net.js', '/shared/physics.js', '/vendor/three.module.js', '/styles.css']) {
    const res = await http(path, 'HEAD');
    assert.equal(res.status, 200);
    assert.match(res.mime, /javascript|css/);
  }
  for (const path of ['/package.json', '/src/../server/index.js', '/server/index.js', '/src/..%2fserver%2findex.js', '/src/%2e%2e%5cpackage.json']) {
    assert.equal((await http(path)).status, 404, path);
  }
  assert.equal((await http('/src/%GG.js')).status, 400);
  assert.equal((await http('/', 'POST')).status, 405);
  console.log('✓ 静态首页、资源、健康检查和路径访问限制');
}

const hit = {
  shotType: 'serve', isServe: true, quality: 'normal',
  pos: { x: 0.5, y: 1.1, z: 3 }, vel: { x: 1, y: 8, z: -16 },
};

async function starts(a, b) {
  const [one, two] = await Promise.all([a.next('match_start'), b.next('match_start')]);
  assert.equal(one.role, 'p1');
  assert.equal(two.role, 'p2');
  assert.match(one.roomId, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(one.roomId, two.roomId);
  assert.deepEqual(one.score, { near: 0, far: 0 });
  assert.deepEqual(two.score, one.score);
  assert.equal(one.server, 'near');
  assert.equal(two.server, one.server);
  assert.equal(one.phase, 'serve');
  assert.equal(one.winner, null);
  assert.equal(one.rallyId, two.rallyId);
  return one;
}

async function checkRoom(a, b, c) {
  c.ws.send('{');
  assert.equal((await c.next('error')).code, 'BAD_MESSAGE');
  c.send('join_room', { roomId: '000000' });
  assert.equal((await c.next('error')).code, 'NO_ROOM');
  a.send('create_room', { nickname: '小李' });
  const { roomId } = await a.next('room_created');
  assert.match(roomId, /^[A-HJ-NP-Z2-9]{6}$/);
  b.send('join_room', { roomId: roomId.toLowerCase(), nickname: '球友乙' });
  let state = await starts(a, b);
  assert.equal(state.roomId, roomId);
  assert.equal(state.opponentName, '球友乙');
  c.send('join_room', { roomId });
  assert.equal((await c.next('error')).code, 'ROOM_FULL');
  b.send('hit', hit);
  assert.equal((await b.next('error')).code, 'BAD_SERVE');
  for (const [sender, peer, direction] of [[a, b, 1], [b, a, -1]]) {
    const pos = { x: 1.2, z: direction * 3, vx: -2, vz: 0.3 };
    sender.send('pos', pos);
    assert.deepEqual(await peer.next('peer_pos'), { type: 'peer_pos', ...pos });
    const shot = direction === 1 ? hit : {
      ...hit, isServe: false, shotType: 'smash', pos: { x: -0.5, y: 2.4, z: -4 },
      vel: { vx: 2, vy: -1, vz: 31 },
    };
    sender.send('hit', shot);
    assert.deepEqual(await peer.next('peer_hit'), {
      type: 'peer_hit', ...shot, side: direction === 1 ? 'near' : 'far', rallyId: state.rallyId,
    });
  }
  console.log('✓ 好友房、角色分配、满房拒绝和双向位置、击球转发');

  async function point(scorer, { alreadyHit, landingResult, singleClaim, winner = null } = {}) {
    const { rallyId, server, score } = state;
    if (!alreadyHit) {
      const [sender, peer] = server === 'near' ? [a, b] : [b, a];
      sender.send('hit', { ...hit, rallyId });
      assert.equal((await peer.next('peer_hit')).rallyId, rallyId);
      // Even after the next serve, a late report from the previous rally cannot score.
      sender.send('point_claim', { scorer, rallyId: rallyId - 1 });
      await sender.barrier();
    }
    const claim = { scorer, rallyId, landingResult, score: { near: 99, far: 99 } };
    if (landingResult) claim.scorer = scorer === 'near' ? 'far' : 'near';
    a.send('point_claim', claim);
    if (!singleClaim) {
      b.send('point_claim', claim);
      a.send('point_claim', claim);
    }
    const [left, right] = await Promise.all([a.next('score_update'), b.next('score_update')]);
    assert.deepEqual(left, right);
    assert.deepEqual(left.score, { ...score, [scorer]: score[scorer] + 1 });
    assert.equal(left.scorer, scorer);
    assert.equal(left.server, scorer);
    assert.equal(left.rallyId, rallyId + 1);
    assert.equal(left.matchOver, !!winner);
    assert.equal(left.winner, winner);
    assert.equal(left.phase, winner ? 'match_over' : 'point_over');
    state = left;
    await Promise.all([a.barrier(), b.barrier()]);
  }

  await point('far', { alreadyHit: true, landingResult: { landed: true, landPos: { x: 1, z: 4 } } });
  await point('near', { landingResult: { hitNet: true, landPos: null }, singleClaim: true });
  for (let i = 1; i < 10; i++) {
    await point('near');
    await point('far');
  }
  await point('near');
  await point('near', { winner: 'near' });
  assert.deepEqual(state.score, { near: 12, far: 10 });
  b.send('hit', hit);
  b.send('point_claim', { scorer: 'far', rallyId: state.rallyId });
  await b.barrier();
  console.log('✓ 双端报分去重、迟到报分、落点与触网判分、换发、10 平后净胜两分');

  async function rematch() {
    a.send('rematch');
    a.send('rematch');
    await a.barrier();
    b.send('rematch');
    state = await starts(a, b);
  }
  await rematch();
  for (let i = 0; i < 14; i++) {
    await point('far');
    await point('near');
  }
  await point('far', { winner: 'far' });
  assert.deepEqual(state.score, { near: 14, far: 15 });
  await rematch();
  for (let i = 1; i <= 11; i++) await point('near', { winner: i === 11 ? 'near' : null });
  assert.deepEqual(state.score, { near: 11, far: 0 });
  a.send('leave_room');
  assert.equal((await b.next('peer_left')).roomId, roomId);
  assert.equal(game.getStats().rooms, 0);
  console.log('✓ 双方同意再战、15 分封顶、11 分常规胜利和离房回收');
}

async function checkQueue(a, b, c) {
  a.send('quick_match');
  a.send('cancel_match');
  await a.barrier();
  assert.equal(game.getStats().waiting, 0);
  const start = performance.now();
  c.send('quick_match');
  const ai = await c.next('match_ai');
  assert.ok(performance.now() - start >= timeout - 5);
  assert.match(ai.nickname, /\p{Script=Han}/u);
  assert.ok(['rookie', 'club', 'provincial', 'master'].includes(ai.difficulty));
  await a.barrier();
  a.send('quick_match');
  await a.barrier();
  b.send('quick_match');
  await starts(a, b);
  assert.equal(game.getStats().waiting, 0);
  await b.close();
  await a.next('peer_left');
  assert.equal(game.getStats().rooms, 0);
  console.log('✓ 取消排队、超时 AI 补位、真人速配和断线清理');
}

async function checkNet(a) {
  // Exercise the browser module against the same real server with ws as its transport.
  const oldLocation = globalThis.location;
  const oldSocket = globalThis.WebSocket;
  globalThis.location = new URL(origin + '/?room=abC234');
  globalThis.WebSocket = TestSocket;
  const pending = {};
  const waitFor = key => within(new Promise(resolve => { pending[key] = resolve; }), key);
  const net = createNetClient({
    onMatchStart: msg => pending.start(msg),
    onPeerPos: msg => pending.pos(msg),
    onPeerHit: msg => pending.hit(msg),
    onScoreUpdate: msg => pending.score(msg),
    onPing: ms => pending.ping(ms),
  });
  try {
    assert.equal(getRoomFromUrl(), 'ABC234');
    assert.equal(buildRoomInviteUrl('DEF567'), origin + '/?room=DEF567');
    const queued = net.quickMatch('取消测试');
    net.cancelMatch();
    assert.equal(await queued, false);
    await net.connect();
    assert.equal(game.getStats().waiting, 0);
    const ping = waitFor('ping');
    a.send('create_room');
    const { roomId } = await a.next('room_created');
    const start = waitFor('start');
    net.joinRoom(roomId, { nickname: '镜像乙' });
    await a.next('match_start');
    const match = await start;
    assert.equal(match.role, 'p2');
    assert.equal(match.server, 'far');
    const pos = { x: 1, z: 2, vx: 3, vz: 4 };
    const mirrored = { x: -1, z: -2, vx: -3, vz: -4 };
    assert.equal(net.sendPos(pos), true);
    assert.equal(net.sendPos(pos), false);
    assert.deepEqual(await a.next('peer_pos'), { type: 'peer_pos', ...mirrored });
    const peerPos = waitFor('pos');
    a.send('pos', pos);
    assert.deepEqual(await peerPos, { type: 'peer_pos', ...mirrored });
    const peerHit = waitFor('hit');
    a.send('hit', hit);
    const received = await peerHit;
    assert.deepEqual(received.pos, { x: -0.5, y: 1.1, z: -3 });
    assert.deepEqual(received.vel, { x: -1, y: 8, z: 16 });
    assert.equal(received.side, 'far');
    net.sendHit({ ...hit, shotType: 'drive', isServe: false, vel: { vx: 2, vy: 3, vz: -20 } });
    const sent = await a.next('peer_hit');
    assert.deepEqual(sent.vel, { vx: -2, vy: 3, vz: 20 });
    assert.deepEqual(sent.pos, received.pos);
    const score = waitFor('score');
    net.sendPointClaim({ scorer: 'near', reason: 'in' });
    const wire = await a.next('score_update');
    const local = await score;
    assert.equal(wire.server, 'far');
    assert.equal(local.server, 'near');
    assert.equal(local.scorer, 'near');
    assert.deepEqual(local.score, { near: 1, far: 0 });
    // Local p2 serves, then reports an in-bounds landing in the other half.
    net.sendHit(hit);
    assert.equal((await a.next('peer_hit')).side, 'far');
    const nextScore = waitFor('score');
    net.sendPointClaim({ scorer: 'far', landingResult: { landPos: { x: 1, y: 0, z: -4 } } });
    assert.deepEqual((await a.next('score_update')).score, { near: 0, far: 2 });
    assert.deepEqual((await nextScore).score, { near: 2, far: 0 });
    assert.equal(net.sendPos(pos), true);
    await a.next('peer_pos');
    assert.ok(Number.isFinite(await ping) && net.getStatus().pingMs >= 0);
    net.leaveRoom();
    await a.next('peer_left');
    assert.equal(net.getStatus().role, null);
    console.log('✓ 邀请链接、p2 双向镜像、位置节流和周期延迟检测');
  } finally {
    net.disconnect();
    globalThis.WebSocket = oldSocket;
    if (oldLocation === undefined) delete globalThis.location;
    else globalThis.location = oldLocation;
  }
}

try {
  await startServer();
  await checkHttp();
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(client));
  await checkRoom(a, b, c);
  await checkQueue(a, b, c);
  await checkNet(a);
  await Promise.all([a.close(), c.close()]);
} finally {
  for (const ws of sockets) ws.terminate();
  await within(game.close(), '关闭服务');
}
assert.deepEqual(game.getStats(), { connections: 0, rooms: 0, waiting: 0 });
assert.equal(game.server.listening, false);
console.log('✓ 所有连接与服务已关闭，联机测试全部通过');
