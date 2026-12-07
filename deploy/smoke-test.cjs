'use strict';

// Run: node deploy/smoke-test.cjs https://your-domain.example
const assert = require('node:assert/strict');
const {WebSocket} = require('ws');
const origin = new URL(process.argv[2] || 'http://127.0.0.1:18081').origin;
const clients = [];
function connect() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(origin.replace(/^http/, 'ws') + '/race-socket', {origin});
    clients.push(socket);
    const messages = [];
    socket.on('message', data => messages.push(JSON.parse(data)));
    socket.once('error', reject);
    socket.once('open', () => resolve({socket, messages}));
  });
}
async function waitFor(client, predicate) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const match = client.messages.find(predicate);
    if (match) return match;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for protocol message');
}
const send = (client, message) => client.socket.send(JSON.stringify(message));
(async () => {
  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /id="onlinePanel"/);
  for (const path of ['/wind-renderer.js', '/online.js', '/race-engine.js', '/scoring.js', '/version.js', '/images/icon.png', '/images/cpu.png', '/images/online.png']) {
    assert.equal((await fetch(origin + path)).status, 200, path);
  }
  const a = await connect();
  const b = await connect();
  send(a, {type: 'create', name: 'Smoke host', windSettings: {amplitude:20,period:20,irregularity:50,vector:{meanSpeed:6,directionVariation:30,speedVariation:30,spatialScale:100,timeScale:60,advectionSpeed:2,updateHz:10}}});
  const {code} = await waitFor(a, m => m.type === 'joined');
  send(b, {type: 'join', name: 'Smoke guest', code});
  await waitFor(b, m => m.type === 'room' && m.players.length === 2);
  await waitFor(a, m => m.type === 'room' && m.players.length === 2);
  send(a, {type: 'start'});
  const staged = await waitFor(a, m => m.type === 'room' && m.phase === 'staging');
  await waitFor(b, m => m.type === 'room' && m.phase === 'staging');
  send(a, {type: 'begin', raceId: staged.raceId});
  await Promise.all([a, b].map(c => waitFor(c, m => m.type === 'room' && m.phase === 'countdown')));
  await Promise.all([a, b].map(c => waitFor(c, m => m.type === 'room' && m.phase === 'racing')));
  const frames = await Promise.all([a, b].map(c => waitFor(c, m => m.type === 'frames' && m.frames.some(f => f.time > 0))));
  assert.equal(frames[0].raceId, frames[1].raceId);
  assert.equal(frames[0].frames.at(-1).boats.length, 5);
  assert.equal(frames[0].windSeed, frames[1].windSeed);
  assert.ok(Number.isInteger(frames[0].windSeed));
  assert.ok(Number.isFinite(frames[0].frames.at(-1).windTime));
  assert.deepEqual(frames[0].windField,frames[1].windField);
  assert.equal(frames[0].windField.settings.vector.meanSpeed,6);
  for(const message of frames)for(const boat of message.frames.at(-1).boats){assert.ok(boat.localWind.speed>=4.2-1e-9&&boat.localWind.speed<=7.8+1e-9);}

  console.log(JSON.stringify({origin, http: 200, websocketClients: 2, room: code, phase: 'racing', boats: 5}));
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  for (const socket of clients) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({type: 'leave'}));
    socket.close();
  }
});
