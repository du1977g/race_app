'use strict';

const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {readFileSync} = require('node:fs');
const {createRequire} = require('node:module');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');
const {defaultBoatSettings} = require('../race-engine');
const root = join(__dirname, '..');

test('再戦ボタンは終了後のホストだけに表示し、接続状況を確認する', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  // Run the actual button rendering and eligibility functions against room states.
  const source = html.slice(html.indexOf('function updateRaceButton()'), html.indexOf('function raceAction()'));
  const buttons = {};
  const context = vm.createContext({
    $: id => buttons[id] ??= {dataset:{},classList:{toggle(){}},setAttribute(name,value){this[name]=value;}}, ownBoat: () => ({}),
    defaultBoatSettings, document:{querySelectorAll:()=>[]},
    raceFrames: [], finished: true, replaying: false, replayPaused: false,
    race: {maneuverBlocked: () => false}, raceEnded: () => false,
    online: null, running: false, countingDown: false, spectating: false, t: 0, markApproach: {},
  });
  vm.runInContext(source, context);
  const players = [{slot: 0, host: true, connected: true}, {slot: 1, host: false, connected: true}];
  function render(phase, slot = 0, connected = true) {
    context.online = {phase, slot, connected, players};
    context.updateRaceButton();
  }
  render('results');
  assert.equal(buttons.tack.textContent, 'レース終了');
  assert.equal(buttons.rematch.hidden, false);
  assert.equal(buttons.rematch.disabled, false);
  render('results', 1);
  assert.equal(buttons.rematch.hidden, true);
  assert.equal(buttons.rematch.disabled, true);
  for (const phase of ['lobby', 'staging', 'countdown', 'racing']) {
    render(phase);
    assert.equal(buttons.rematch.hidden, true);
    assert.equal(buttons.rematch.disabled, true);
    assert.equal(buttons.normalRaceControls.hidden,phase==='countdown');
    assert.equal(buttons.prestartControls.hidden,phase!=='countdown');
    assert.equal(buttons.restartRace.hidden,!['staging','countdown','racing'].includes(phase));
    assert.equal(buttons.restartRace.textContent,['countdown','racing'].includes(phase)?'リスタート':'再読み込み');
    if(phase==='countdown')assert.equal(buttons.pump.hidden,true);
  }
  render('results', 0, false);
  assert.equal(buttons.rematch.disabled, true);
  players[1].connected = false;
  render('results');
  assert.equal(buttons.rematch.disabled, true);
  players.pop();
  render('results');
  assert.equal(buttons.rematch.disabled, true);
  context.online = null;
  context.updateRaceButton();
  assert.equal(buttons.rematch.hidden, true);
});

function setupServer(now) {
  const intervals = [];
  let sockets;
  class SocketServer extends EventEmitter {
    clients = new Set();
    constructor() { super(); sockets = this; }
  }
  const localRequire = createRequire(join(root, 'server.js'));
  const context = vm.createContext({
    require: name => name === 'ws' ? {WebSocket: {OPEN: 1}, WebSocketServer: SocketServer} :
      name === 'node:http' ? {createServer: () => ({on() {}, listen() {}})} : localRequire(name),
    __dirname: root, process: {env: {}}, console,
    Date: {now},
    setInterval: (callback, ms) => { intervals.push({callback, ms}); return {unref() {}}; },
  });
  vm.runInContext(readFileSync(join(root, 'server.js'), 'utf8'), context);
  function connect() {
    const socket = new EventEmitter();
    Object.assign(socket, {readyState: 1, bufferedAmount: 0, messages: [],
      send(data) { this.messages.push(JSON.parse(data)); }, close() { this.emit('close'); }});
    sockets.emit('connection', socket);
    return socket;
  }
  const send = (socket, message) => socket.emit('message', JSON.stringify(message));
  return {connect, send, tick: intervals.find(timer => timer.ms === 50).callback};
}

test('ホストの再戦操作で全員が準備の再操作なしに次のレースへ進む', () => {
  let now = 0;
  const {connect, send, tick} = setupServer(() => now);
  const practice = {amplitude: 10, period: 10, irregularity: 0};
  const difficult = {amplitude: 20, period: 30, irregularity: 100};
  const standard = {amplitude: 15, period: 20, irregularity: 50};
  const host = connect();
  send(host, {type: 'create', name: 'Host', windSettings: practice});
  send(host, {type: 'start'});
  assert.equal(host.room.phase, 'lobby');
  const guest = connect();
  send(guest, {type: 'join', code: host.room.code, name: 'Guest'});
  assert.deepEqual(host.room.windSettings, practice);
  assert.deepEqual(guest.messages.findLast(message => message.type === 'room').windSettings, practice);
  assert.deepEqual(host.room.boatSettings, defaultBoatSettings);
  send(guest, {type: 'windSettings', settings: difficult, boatSettings: {pumpCount: 8}, raceFormat: 'B'});
  assert.deepEqual(host.room.windSettings, practice);
  assert.deepEqual(host.room.boatSettings, defaultBoatSettings);
  assert.equal(host.room.raceFormat, 'A');
  assert.equal(guest.messages.at(-1).type, 'windSettingsError');
  send(host, {type: 'windSettings', settings: difficult, boatSettings: {pumpCount: 9}});
  assert.deepEqual(host.room.windSettings, practice);
  assert.deepEqual(host.room.boatSettings, defaultBoatSettings);
  assert.equal(host.messages.at(-1).type, 'windSettingsError');
  send(host, {type: 'windSettings', settings: {...standard, amplitude: 41}});
  assert.deepEqual(host.room.windSettings, practice);
  assert.equal(host.messages.at(-1).type, 'windSettingsError');
  send(guest, {type: 'start'});
  assert.equal(host.room.phase, 'lobby');
  guest.player.socket = null;
  send(host, {type: 'start'});
  assert.equal(host.room.phase, 'lobby');
  guest.player.socket = guest;
  send(host, {type: 'start'});
  const room = host.room;
  const firstRaceId = room.raceId;
  assert.equal(room.phase, 'staging');
  const stagedFrame = JSON.stringify(room.frames[0]);
  now = 5000;tick();
  assert.equal(room.phase, 'staging');
  assert.equal(JSON.stringify(room.frames[0]), stagedFrame);
  send(guest, {type: 'begin', raceId: firstRaceId});
  send(host, {type: 'begin', raceId: firstRaceId - 1});
  send(host, {type: 'start'});
  assert.equal(room.phase, 'staging');
  guest.player.socket = null;
  send(host, {type: 'begin', raceId: firstRaceId});
  assert.equal(room.phase, 'staging');
  guest.player.socket = guest;
  // Changes on the course screen apply when the countdown is started.
  send(host, {type: 'windSettings', settings: difficult});
  send(host, {type: 'windSettings', settings: practice});
  const course = {...room.race.markApproach};
  const stagedPositions = room.frames[0].boats.map(boat => [boat.x, boat.y]);
  send(host, {type: 'begin', raceId: firstRaceId});
  assert.equal(room.phase, 'countdown');
  send(host, {type:'pump',raceId:firstRaceId});
  assert.equal(room.race.boats[host.player.slot].pumpsLeft,3);
  assert.equal(room.raceId, firstRaceId);
  assert.deepEqual({...room.race.markApproach}, course);
  assert.ok(room.frames[0].boats.every(boat=>boat.x>.445&&boat.x<.555&&boat.y>.87));
  const countdownStart = now;
  assert.deepEqual(room.race.windSettings, practice);
  send(host, {type: 'windSettings', settings: difficult, countdownSeconds:15});
  assert.equal(room.countdownSeconds,15);
  assert.equal(room.race.countdownSeconds,15);
  assert.deepEqual(room.windSettings, difficult);
  assert.deepEqual(room.race.windSettings, practice);
  assert.ok(room.frames[0].boats.every(boat => [1,-1].includes(boat.side)));
  const startPositions = room.frames[0].boats.map(boat => [boat.x, boat.y, boat.side]);
  for (const elapsed of [1000, 1999, 2999]) {
    now = countdownStart + elapsed;
    tick();
    assert.equal(room.phase, 'countdown');
    assert.equal(room.race.time, 0);
    for(const {slot} of [host.player,guest.player]){
      assert.ok(room.frames[0].boats[slot].y>startPositions[slot][1]);
      assert.equal(room.frames[0].boats[slot].side,startPositions[slot][2]);
    }
    for (const socket of [host, guest]) {
      const latest = socket.messages.findLast(message => message.type === 'frames');
      assert.equal(latest.frames[0].time, 0);
      assert.equal(latest.frames[0].wind, room.race.wind);
    }
  }
  send(host,{type:'prestart',raceId:firstRaceId,mode:'back'});
  assert.equal(room.race.boats[host.player.slot].prestartRemaining,1);
  assert.equal(room.race.boats[host.player.slot].prestartMode,'back');
  now = countdownStart + 15000;tick();
  assert.equal(room.race.boats[host.player.slot].prestartRemaining,0);
  assert.equal(room.phase, 'racing');
  assert.equal(room.race.time, 0);
  now+=50;tick();
  const pumped=room.race.boats[host.player.slot];
  send(host,{type:'pump',raceId:firstRaceId-1});assert.equal(pumped.pumpsLeft,3);
  send(host,{type:'pump',raceId:firstRaceId});assert.equal(pumped.pumpsLeft,2);
  send(host,{type:'pump',raceId:firstRaceId});assert.equal(pumped.pumpsLeft,2);
  assert.equal(room.race.boats[guest.player.slot].pumpsLeft,3);
  now+=50;tick();
  for(const socket of [host,guest]){
    const frame=socket.messages.findLast(message=>message.type==='frames').frames.at(-1);
    assert.equal(frame.boats[host.player.slot].pumpsLeft,2);
    assert.ok(frame.boats[host.player.slot].pumpRemaining>0);
  }
  send(host, {type: 'windSettings', settings: standard, raceFormat: 'B'});
  assert.deepEqual(room.windSettings, standard);
  assert.deepEqual(room.race.windSettings, practice);
  assert.equal(room.raceFormat, 'B');
  assert.equal(room.race.format, 'A');
  room.tick = 6000;
  now = room.startAt + 300050;
  tick();
  assert.equal(room.phase, 'racing');
  assert.ok(room.race.boats.every(boat => !boat.retired));
  room.race.boats.forEach(boat => { boat.human = false; });
  for (let step = 0; step < 6100 && room.phase !== 'results'; step++) {
    now += 50;
    tick();
  }
  assert.equal(room.phase, 'results');
  assert.equal(room.series.races.length, 1);
  assert.equal(room.series.entries.length, 5);
  for (const socket of [host, guest]) {
    assert.equal(socket.messages.findLast(message => message.type === 'room').series.races.length, 1);
  }
  send(guest, {type: 'resetResults'});
  assert.equal(room.series.races.length, 1);
  send(guest, {type: 'rematch', raceId: firstRaceId});
  send(host, {type: 'rematch', raceId: firstRaceId - 1});
  assert.equal(room.raceId, firstRaceId);
  guest.player.socket = null;
  send(host, {type: 'rematch', raceId: firstRaceId});
  assert.equal(room.raceId, firstRaceId);
  guest.player.socket = guest;
  const boatSettings = {...defaultBoatSettings, pumpCount: 8, upwindPumpSpeedIncrease: 50, downwindPumpSpeedIncrease: 15, tackSeconds: 1.5};
  send(host, {type: 'windSettings', settings: standard, boatSettings, countdownSeconds:25});
  assert.deepEqual(room.race.boatSettings, defaultBoatSettings);
  assert.deepEqual(guest.messages.at(-1).boatSettings, boatSettings);
  send(host, {type: 'rematch', raceId: firstRaceId});
  assert.equal(room.phase, 'countdown');
  assert.equal(room.raceId, firstRaceId + 1);
  assert.deepEqual(room.race.windSettings, standard);
  assert.deepEqual(room.race.boatSettings, boatSettings);
  assert.equal(room.race.format, 'B');
  for (const socket of [host, guest]) {
    const state = socket.messages.findLast(message => message.type === 'room');
    assert.equal(state.phase, 'countdown');
    assert.equal(state.raceId, room.raceId);
    assert.equal(state.activeRaceFormat, 'B');
    assert.equal(state.countdownSeconds,25);
    assert.equal(state.countdownMs,25000);
    assert.equal(socket.messages.at(-1).type, 'frames');
    assert.equal(socket.messages.at(-1).frames[0].time, 0);
    assert.ok(socket.messages.at(-1).frames[0].boats.every(boat => [1,-1].includes(boat.side)));
    assert.ok(socket.messages.at(-1).frames[0].boats.every(boat => boat.pumpsLeft === 8));
    assert.ok(socket.messages.at(-1).frames[0].boats.every(boat => boat.lap === 1));
  }
  send(host, {type: 'rematch', raceId: firstRaceId});
  assert.equal(room.raceId, firstRaceId + 1);
  now += 25000;
  tick();
  assert.equal(room.phase, 'racing');
  send(host, {type: 'resetResults'});
  assert.equal(room.series.races.length, 1);
  room.race.boats[host.player.slot].finishAt = 0;
  Object.assign(room.race.boats[guest.player.slot], {x: .05, y: 2});
  for (let step = 0; step < 599; step++) {
    now += 50;
    tick();
  }
  assert.equal(room.phase, 'racing');
  now += 50;
  tick();
  assert.equal(room.phase, 'results');
  assert.equal(room.race.time, 30);
  assert.equal(guest.messages.findLast(message => message.type === 'frames').frames.at(-1).boats[guest.player.slot].dnf, true);
  assert.equal(room.series.races[1].results[guest.player.slot].status, 'DNF');
  assert.equal(room.series.races.length, 2);
  assert.equal(room.series.entries.length, 5);
  send(host, {type: 'resetResults'});
  assert.equal(room.series.races.length, 0);
  for (const socket of [host, guest]) {
    assert.equal(socket.messages.findLast(message => message.type === 'room').series.races.length, 0);
  }
  // Resetting while looking at the previous race must not record it again.
  tick();
  assert.equal(room.series.races.length, 0);
  // Registration closes at the exact three-minute boundary, without ending the room.
  room.registrationDeadline = now + 1000;
  now += 999;
  const lateGuest = connect();
  send(lateGuest, {type: 'join', code: room.code, name: 'Before deadline'});
  assert.ok(lateGuest.messages.some(m => m.type === 'joined'));
  now += 1;
  const rejected = connect();
  send(rejected, {type: 'join', code: room.code, name: 'After deadline'});
  assert.ok(rejected.messages.some(m => m.type === 'error' && m.message.includes('3分')));
  const resumed = connect();
  lateGuest.close = () => {};
  send(resumed, {type: 'resume', code: room.code, token: lateGuest.player.token});
  assert.ok(resumed.messages.some(m => m.type === 'joined'));
  // Restart returns the whole room to staging and never records an interrupted race.
  const beforeRestart=room.raceId,savedCount=room.series.races.length;
  send(guest,{type:'restart',raceId:beforeRestart});
  assert.equal(room.raceId,beforeRestart);
  send(host,{type:'restart',raceId:beforeRestart});
  assert.equal(room.phase,'staging');assert.equal(room.raceId,beforeRestart+1);
  assert.equal(room.race.time,0);assert.equal(room.series.races.length,savedCount);
  now+=100;tick();assert.equal(room.phase,'staging');
  send(host,{type:'begin',raceId:room.raceId});assert.equal(room.phase,'countdown');
  now+=25050;tick();assert.equal(room.phase,'racing');
  guest.player.socket=null;
  send(host,{type:'restart',raceId:room.raceId});
  guest.player.socket=guest;
  assert.equal(room.phase,'staging');assert.equal(room.race.time,0);
  assert.equal(room.series.races.length,savedCount);
});

for (const raceFormat of ['A', 'B']) {
  test('レース' + raceFormat + 'で切断艇を一時操舵し、復帰・完走・期限切れを処理する', () => {
    let now = 0;
    const {connect, send, tick} = setupServer(() => now);
    function advance(ms) {
      for (let elapsed = 0; elapsed < ms; elapsed += 50) {
        now += 50;
        tick();
      }
    }
    const host = connect(), guest = connect(), departing = connect(), leaving = connect();
    send(host, {type: 'create', name: 'Host', raceFormat});
    const room = host.room;
    send(guest, {type: 'join', code: room.code, name: 'Guest'});
    send(departing, {type: 'join', code: room.code, name: 'Departing'});
    send(leaving, {type: 'join', code: room.code, name: 'Leaving'});
    send(host, {type: 'start'});
    send(host, {type: 'begin', raceId: room.raceId});
    const {race, raceId} = room;
    const boat = race.boats[guest.player.slot];
    const pumpsLeft = boat.pumpsLeft;
    send(leaving, {type: 'leave'});
    assert.equal(race.boats[leaving.player.slot].retired, true);
    guest.close();
    assert.equal(room.phase, 'countdown');
    assert.equal(boat.temporaryHelm, true);
    advance(350);
    assert.ok(host.messages.findLast(m => m.type === 'frames').frames[0].boats[guest.player.slot].temporaryHelm);
    const resumed = connect();
    send(resumed, {type: 'resume', code: room.code, token: guest.player.token});
    const frame = resumed.messages.at(-1).current.boats[guest.player.slot];
    assert.equal(frame.temporaryHelm, false);
    assert.equal(frame.x, boat.x);
    assert.equal(frame.y, boat.y);
    assert.equal(frame.pumpsLeft, pumpsLeft);
    advance(room.startAt - now + 50);
    send(resumed, {type: 'maneuver', raceId});
    assert.equal(boat.turning, true);
    resumed.close();
    advance(3500);
    assert.equal(boat.turning, false);
    assert.equal(boat.pumpsLeft, pumpsLeft);
    assert.equal(room.phase, 'racing');

    // Put the temporarily steered boat on the last leg, just before the line.
    const other = race.boats[departing.player.slot];
    departing.close();
    host.close();
    const timeWhileOffline = race.time;
    advance(100);
    assert.ok(race.time > timeWhileOffline);
    const restoredHost = connect();
    send(restoredHost, {type: 'resume', code: room.code, token: host.player.token});
    assert.equal(restoredHost.messages.at(-1).current.boats[host.player.slot].temporaryHelm, false);
    const line = race.startLine;
    const x = (line.left.x + line.right.x) / 2;
    Object.assign(boat, {x, y: line.yAt(x) - .002, leg: 'downwind', lap: raceFormat === 'B' ? 2 : 1,
      turning: false, markAssist: false, markRoute: null, startAssist: null});
    advance(500);
    assert.ok(boat.finishAt != null);
    assert.equal(boat.finishedUnderTemporaryHelm, true);
    advance(29400);
    assert.equal(other.retired, true);
    assert.equal(boat.retired, false);
    assert.equal(room.seats[departing.player.slot], null);
    advance(500);
    assert.equal(room.series.races.at(-1).results[guest.player.slot].finishedUnderTemporaryHelm, true);
    const expired = connect();
    send(expired, {type: 'resume', code: room.code, token: departing.player.token});
    assert.equal(expired.messages.at(-1).type, 'expired');
    restoredHost.close();
    advance(30000);
    const closedRoom = connect();
    send(closedRoom, {type: 'resume', code: room.code, token: host.player.token});
    assert.equal(closedRoom.messages.at(-1).type, 'expired');
  });
}


test('レースA・Bでコース再読み込みを共有し、表示中の配置でスタートする', () => {
  for (const raceFormat of ['A', 'B']) {
    const {connect, send} = setupServer(() => 0);
    const host = connect(), guest = connect();
    send(host, {type: 'create', name: 'Host', raceFormat, startLineAngleMode: 'random'});
    const {room} = host;
    send(guest, {type: 'join', code: room.code, name: 'Guest'});
    send(host, {type: 'start'});
    const originalId = room.raceId, originalAngle = room.race.startLineAngle;
    send(guest, {type: 'restart', raceId: originalId});
    assert.equal(room.raceId, originalId);
    send(host, {type: 'restart', raceId: originalId});
    assert.equal(room.phase, 'staging');
    assert.equal(room.raceId, originalId + 1);
    const angle = room.race.startLineAngle;
    assert.notEqual(angle, originalAngle);
    for (const socket of [host, guest]) {
      assert.equal(socket.messages.at(-1).startLineAngle, angle);
      assert.equal(socket.messages.at(-1).mark, room.race.markApproach.left);
    }
    const settings = room.windSettings;
    send(host, {type: 'windSettings', settings, upperMark: {mode: 'manual', position: 71}});
    assert.equal(host.messages.at(-1).type, 'windSettingsError');
    send(host, {type: 'windSettings', settings, upperMark: {mode: 'manual', position: 65}});
    const mark = room.race.markApproach.left;
    assert.ok(Math.abs((mark + room.race.markApproach.right) / 2 - .65) < 1e-9);
    assert.equal(room.race.startLineAngle, angle);
    assert.equal(guest.messages.at(-1).mark, mark);
    send(host, {type: 'restart', raceId: room.raceId});
    assert.equal(room.race.markApproach.left, mark);
    const stagedAngle = room.race.startLineAngle;
    send(host, {type: 'begin', raceId: room.raceId});
    assert.equal(room.phase, 'countdown');
    assert.equal(room.race.format, raceFormat);
    assert.equal(room.race.startLineAngle, stagedAngle);
    assert.equal(room.race.markApproach.left, mark);
    assert.equal(guest.messages.at(-1).mark, mark);
  }
});

test('戦略モードのルームは参加・再接続後も戦略モードとして配信される', () => {
  const {connect, send} = setupServer(() => 0);
  const host = connect(), guest = connect(), regularHost = connect();
  send(regularHost, {type: 'create', name: 'Regular'});
  assert.equal(regularHost.messages.at(-1).mode, 'online');
  send(host, {type: 'create', name: 'Host', mode: 'strategy'});
  const {room} = host;
  send(guest, {type: 'join', code: room.code, name: 'Guest'});
  assert.equal(guest.messages.find(message => message.type === 'joined').mode, 'strategy');
  assert.equal(guest.messages.at(-1).mode, 'strategy');
  send(host, {type: 'start'});
  send(host, {type: 'begin', raceId: room.raceId});
  assert.equal(room.phase, 'countdown');
  guest.close();
  const resumed = connect();
  send(resumed, {type: 'resume', code: room.code, token: guest.player.token});
  assert.equal(resumed.messages.find(message => message.type === 'joined').mode, 'strategy');
  assert.equal(resumed.messages.find(message => message.type === 'room').phase, 'countdown');
  assert.equal(resumed.messages.at(-1).type, 'frames');
});


test('戦略モードはレースA・Bを1艇で開催し、CPU艇を順位と成績に含めない', () => {
  for (const raceFormat of ['A', 'B']) {
    let now = 0;
    const {connect, send, tick} = setupServer(() => now);
    const host = connect();
    send(host, {type: 'create', name: 'Host', mode: 'strategy', raceFormat});
    const {room} = host;
    send(host, {type: 'start'});
    assert.equal(room.phase, 'staging');
    const boat = room.race.boats[host.player.slot];
    assert.equal(room.race.rankedBoats().length, 1);
    const staged = host.messages.at(-1).frames[0];
    assert.deepEqual(staged.order, [0]);
    assert.equal(staged.boats.filter(entry => !entry.absent).length, 1);
    send(host, {type: 'begin', raceId: room.raceId});
    assert.equal(room.phase, 'countdown');
    const placedAt = [boat.x, boat.y];
    now += 1000;
    tick();
    assert.deepEqual([boat.x, boat.y], placedAt);
    now = room.startAt + 50;
    tick();
    assert.equal(room.phase, 'racing');
    const line = room.race.startLine;
    Object.assign(boat, {x: .5, y: line.yAt(.5) - .001, leg: 'downwind', lap: raceFormat === 'B' ? 2 : 1});
    for (let i = 0; i < 10 && room.phase === 'racing'; i++) {
      now += 50;
      tick();
    }
    assert.equal(room.phase, 'results');
    assert.equal(room.series.entries.length, 1);
    assert.equal(room.series.races[0].results.length, 1);
    send(host, {type: 'rematch', raceId: room.raceId});
    assert.equal(room.phase, 'countdown');
  }
});

test('戦略モードの配置は自艇とホストの全艇操作に限り、カウントダウン中だけ反映する', () => {
  let now = 0;
  const {connect, send, tick} = setupServer(() => now);
  const host = connect();
  send(host, {type: 'create', name: 'Host', mode: 'strategy', startLineAngle: 15});
  const {room} = host;
  const guests = Array.from({length: 4}, (_, i) => {
    const guest = connect();
    send(guest, {type: 'join', name: 'Guest ' + (i + 1), code: room.code});
    return guest;
  });
  const rejected = connect();
  send(rejected, {type: 'join', name: 'Sixth', code: room.code});
  assert.equal(rejected.messages.at(-1).type, 'error');
  send(host, {type: 'start'});
  assert.equal(room.race.rankedBoats().length, 5);
  const {race, raceId} = room;
  const guest = guests[0], other = guests[1], boat = race.boats[guest.player.slot];
  const place = (sender, target, x, y) => send(sender, {type: 'placeBoat', slot: target.player.slot, raceId, x, y});
  const initial = [boat.x, boat.y];
  place(host, guest, .6, .95);
  assert.deepEqual([boat.x, boat.y], initial);
  send(host, {type: 'begin', raceId});
  const start = [boat.x, boat.y];
  place(other, guest, .6, .95);
  assert.deepEqual([boat.x, boat.y], start);
  place(guest, guest, .5, .2);
  assert.equal(boat.x, .5);
  assert.ok(boat.y > race.startLine.yAt(.5));
  place(host, guest, .68, .94);
  assert.deepEqual([boat.x, boat.y], [.68, .94]);
  now += 500;
  tick();
  assert.deepEqual([boat.x, boat.y], [.68, .94]);
  const remote = guests[2].messages.at(-1).frames[0].boats[guest.player.slot];
  assert.deepEqual([remote.x, remote.y], [.68, .94]);
  send(guest, {type: 'prestart', mode: 'upwind', raceId});
  now += 400;
  tick();
  assert.ok(boat.y < .94);
  place(host, guest, .68, .94);
  send(guest, {type: 'maneuver', raceId});
  assert.equal(boat.turning, true);
  now = room.startAt;
  place(host, guest, .32, .95);
  assert.deepEqual([boat.x, boat.y], [.68, .94]);
});
