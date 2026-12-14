'use strict';

const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {randomBytes} = require('node:crypto');
const {join} = require('node:path');
const {WebSocket, WebSocketServer} = require('ws');
const {createRace, onlineCourse, validateCountdownSeconds, defaultWindSettings, validateWindSettings, validateBoatSettings, validateRaceFormat, validateStartLineAngle, validateStartLineAngleMode, validateUpperMark} = require('./race-engine');
const {createSeries, recordRace} = require('./scoring');

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/version.js', ['version.js', 'text/javascript; charset=utf-8']],
  ['/race-engine.js', ['race-engine.js', 'text/javascript; charset=utf-8']],
  ['/online.js', ['online.js', 'text/javascript; charset=utf-8']],
  ['/scoring.js', ['scoring.js', 'text/javascript; charset=utf-8']],
  ['/wind-renderer.js', ['wind-renderer.js', 'text/javascript; charset=utf-8']],
  ['/images/icon.png', ['images/icon.png', 'image/png']],
  ['/images/cpu.png', ['images/cpu.png', 'image/png']],
  ['/images/online.png', ['images/online.png', 'image/png']],
  ['/images/strategy.png', ['images/strategy.png', 'image/png']],
]);
const rooms = new Map();
const seatCount = 5;
const graceMs = 30_000;
const registrationMs = 3 * 60_000;
const tickMs = 50;

const server = createServer(async (request, response) => {
  const asset = assets.get(request.url.split('?')[0]);
  if (!asset || !['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(join(__dirname, asset[0]));
    response.writeHead(200, {
      'Content-Type': asset[1],
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(500).end();
  }
});

const sockets = new WebSocketServer({
  noServer: true,
  maxPayload: 1024,
});
server.on('upgrade', (request, socket, head) => {
  let sameOrigin = false;
  try {
    const origin = new URL(request.headers.origin);
    sameOrigin = ['http:', 'https:'].includes(origin.protocol) && origin.host === request.headers.host;
  } catch {}
  if (!sameOrigin || request.url !== '/race-socket' || sockets.clients.size >= 300) {
    socket.destroy();
    return;
  }
  sockets.handleUpgrade(request, socket, head, client => sockets.emit('connection', client));
});

function send(socket, message) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 8_000_000) {
    socket.terminate();
    return;
  }
  socket.send(JSON.stringify(message));
}

function members(room) {
  return room.seats.flatMap((player, slot) => player ? [[player, slot]] : []);
}

function publishRoom(room) {
  const players = members(room).map(([player, slot]) => ({
    slot, name: player.name,
    connected: Boolean(player.socket), host: player.slot === room.host,
  }));
  for (const [player] of members(room)) {
    send(player.socket, {
      type: 'room', code: room.code, slot: player.slot, phase: room.phase, mode: room.mode,
      players, raceId: room.raceId, inRace: player.raceId === room.raceId, countdownMs: Math.max(0, (room.startAt ?? 0) - Date.now()),
      series: room.series, windSettings: room.windSettings, boatSettings: room.boatSettings, registrationDeadline: room.registrationDeadline,
      raceFormat: room.raceFormat, countdownSeconds: room.countdownSeconds, activeRaceFormat: room.race?.format,
      startLineAngle: room.startLineAngle, startLineAngleMode: room.startLineAngleMode, activeStartLineAngle: room.race?.startLineAngle, upperMark: room.upperMark,
    });
  }
}

function snapshot(race) {
  return {
    time: race.time, wind: race.wind, speed: race.speed, windTime: race.windTime,
    order: race.rankedBoats().map(boat => race.boats.indexOf(boat)),
    boats: race.boats.map(boat => ({
      prestartMode: boat.prestartMode, prestartRemaining: boat.prestartRemaining, x: boat.x, y: boat.y, side: boat.side, heading: boat.heading, localWind: boat.localWind,
      pumpsLeft: boat.pumpsLeft, pumpRemaining: boat.pumpRemaining,
      displayHeading: boat.displayHeading, leg: boat.leg, lap: boat.lap, turning: boat.turning,
      markRoute: Boolean(boat.markRoute), markAssist: boat.markAssist, startAssist: boat.startAssist, autoTackUntil: boat.autoTackUntil, autoJibeUntil: boat.autoJibeUntil, finishAssist: boat.finishAssist,
      starboardCall: boat.starboardCall, absent: Boolean(boat.absent),
      finishAt: boat.finishAt, temporaryHelm: boat.temporaryHelm && !race.raceEnded(boat),
      finishedUnderTemporaryHelm: boat.finishedUnderTemporaryHelm, retiredAt: boat.retiredAt, dnf: boat.dnf, missedFinish: boat.missedFinish, retired: boat.retired,
    })),
  };
}

function sendFrames(room, socket, from, includeCurrent = false) {
  send(socket, {
    type: 'frames', raceId: room.raceId, from, windSeed: room.race.windSeed, windField: room.race.windDescriptor,
    startLineAngle: room.race.startLineAngle, mark: room.race.markApproach.left, names: room.names,
    frames: room.frames.slice(from),
    ...(includeCurrent && {current: snapshot(room.race)}),
  });
}

function removePlayer(room, player) {
  room.seats[player.slot] = null;
  if (room.mode === 'strategy' && room.phase === 'staging') {
    room.race.boats[player.slot].absent = true;
    room.frames = [snapshot(room.race)];
  }
  if (room.host === player.slot) {
    const remaining = members(room);
    room.host = (remaining.find(([member]) => member.socket) ?? remaining[0])?.[1];
  }
}

function activeBoat(room, player) {
  if (!['countdown', 'racing'].includes(room.phase) || player.raceId !== room.raceId) return;
  const boat = room.race.boats[player.slot];
  if (!room.race.raceEnded(boat)) return boat;
}

function retireBoat(room, player) {
  const boat = activeBoat(room, player);
  if (!boat) return;
  boat.temporaryHelm = false;
  boat.retired = true;
  boat.retiredAt = room.race.windTime;
}

function disconnect(socket, leaving = false) {
  const {room, player} = socket;
  if (!player || player.socket !== socket) return;
  player.socket = null;
  player.expires = Date.now() + graceMs;
  if (leaving) {
    retireBoat(room, player);
    removePlayer(room, player);
  } else {
    const boat = activeBoat(room, player);
    if (boat) boat.temporaryHelm = true;
  }
  if (!members(room).length) rooms.delete(room.code);
  else publishRoom(room);
}

function joinRoom(socket, message) {
  const code = typeof message.code === 'string' ? message.code.toUpperCase() : '';
  if (message.type === 'resume') {
    const room = rooms.get(code);
    const player = room && members(room).find(([seat]) => seat.token === message.token)?.[0];
    if (!player || (!player.socket && player.expires <= Date.now())) {
      return send(socket, {type: 'expired'});
    }
    const previous = player.socket;
    player.socket = socket;
    const boat = activeBoat(room, player);
    if (boat) boat.temporaryHelm = false;
    previous?.close(4001);
    attach(socket, room, player);
    return;
  }

  const name = typeof message.name === 'string' ? message.name.trim() : '';
  if (!name || [...name].length > 16 || /[\p{Cc}\p{Cf}]/u.test(name)) {
    return send(socket, {type: 'error', message: '自艇の名前を1〜16文字で入力してください。'});
  }

  let room = rooms.get(code);
  if (message.type === 'create') {
    const mode = message.mode ?? 'online';
    if (mode !== 'online' && mode !== 'strategy') return send(socket, {type: 'error', message: '対戦モードを選択してください。'});
    if (rooms.size >= 50) return send(socket, {type: 'error', message: '現在ルームが満室です。'});
    let windSettings, boatSettings, raceFormat, countdownSeconds, startLineAngle, startLineAngleMode, upperMark;
    try { windSettings = validateWindSettings(message.windSettings ?? defaultWindSettings); }
    catch { return send(socket, {type: 'error', message: '風の設定が範囲外です。'}); }
    try { boatSettings = validateBoatSettings(message.boatSettings); }
    catch { return send(socket, {type: 'error', message: '艇の設定が範囲外です。'}); }
    try { raceFormat = validateRaceFormat(message.raceFormat); }
    catch { return send(socket, {type: 'error', message: 'レース形式を選択してください。'}); }
    try { countdownSeconds = validateCountdownSeconds(message.countdownSeconds); }
    catch { return send(socket, {type: 'error', message: 'カウントダウン時間が範囲外です。'}); }
    let newCode;
    do {
      newCode = randomBytes(4).toString('hex').toUpperCase();
    } while (rooms.has(newCode));
    try { startLineAngle = validateStartLineAngle(message.startLineAngle); }
    catch { return send(socket, {type: 'error', message: 'スタートラインの角度が範囲外です。'}); }
    try { startLineAngleMode = validateStartLineAngleMode(message.startLineAngleMode); }
    catch { return send(socket, {type: 'error', message: 'スタートラインの角度の設定方法を選択してください。'}); }
    try { upperMark = validateUpperMark(message.upperMark); }
    catch { return send(socket, {type: 'error', message: '上マークの設定が範囲外です。'}); }
    room = {code: newCode, mode, seats: Array(seatCount).fill(null), host: 0, phase: 'lobby', raceId: 0, series: createSeries(), windSettings, boatSettings, raceFormat, countdownSeconds, startLineAngle, startLineAngleMode, upperMark, registrationDeadline: Date.now() + registrationMs};
    rooms.set(newCode, room);
  }
  if (!room) return send(socket, {type: 'error', message: 'ルームが見つかりません。'});
  if (Date.now() >= room.registrationDeadline) {
    return send(socket, {type: 'error', message: '参加受付はルーム作成から3分で終了しました。新しいルームを作成してください。'});
  }
  if (room.phase !== 'lobby' && room.phase !== 'results') {
    return send(socket, {type: 'error', message: 'レース中です。終了後に参加できます。'});
  }
  const slot = room.seats.indexOf(null);
  if (slot < 0) return send(socket, {type: 'error', message: 'このルームは満員です。'});
  const player = {slot, socket, name, id: randomBytes(12).toString('hex'), token: randomBytes(24).toString('hex')};
  room.seats[slot] = player;
  attach(socket, room, player);
}

function attach(socket, room, player) {
  socket.room = room;
  socket.player = player;
  send(socket, {type: 'joined', code: room.code, token: player.token, mode: room.mode});
  publishRoom(room);
  if (room.race) sendFrames(room, socket, 0, true);
}

function startRace(room, staging = false, course) {
  const players = members(room);
  const interrupting = staging && ['staging', 'countdown', 'racing'].includes(room.phase);
  if (!interrupting && (players.length < (room.mode === 'strategy' ? 1 : 2) || players.some(([player]) => !player.socket))) return;

  const prepared = !staging && room.phase === 'staging';
  if (prepared) course = {markLeft: room.race.markApproach.left, startLineAngle: room.race.startLineAngle};
  const race = prepared ? room.race : createRace({prestartWindDrift: room.mode !== 'strategy'});
  room.race = race;
  if (!prepared) room.raceId++;
  room.names = race.boats.map((boat, slot) => room.seats[slot]?.name ?? boat.name);
  room.entrants = race.boats.map((boat, slot) => ({
    id: room.seats[slot]?.id ?? 'cpu-' + slot,
    name: room.seats[slot]?.name ?? boat.name + ' (CPU)',
    color: boat.color,
  }));
  for (const [player, slot] of players) {
    player.raceId = room.raceId;
  }
  race.boats.forEach((boat, slot) => {
    boat.human = Boolean(room.seats[slot]);
    boat.absent = room.mode === 'strategy' && !boat.human;
  });
  if (!prepared) race.randomizeStartPositions();
  race.prepare(onlineCourse.height / onlineCourse.width, {windSettings: room.windSettings, boatSettings: room.boatSettings, format: room.raceFormat, countdownSeconds: room.countdownSeconds, startLineAngle: room.startLineAngle, startLineAngleMode: room.startLineAngleMode, upperMark: room.upperMark, course});
  room.phase = staging ? 'staging' : 'countdown';
  room.startAt = staging ? null : Date.now() + race.countdownSeconds * 1000;
  room.lastCountdownFrameAt = Date.now();
  room.tick = 0;
  room.frames = [snapshot(race)];
  publishRoom(room);
  for (const [player] of players) sendFrames(room, player.socket, 0);
}

sockets.on('connection', socket => {
  socket.alive = true;
  socket.connectedAt = Date.now();
  socket.on('pong', () => { socket.alive = true; });
  socket.on('error', () => socket.terminate());
  socket.on('close', () => disconnect(socket));
  socket.on('message', data => {
    const now = Date.now();
    if (now - (socket.windowStart ?? 0) >= 1000) {
      socket.windowStart = now;
      socket.messageCount = 0;
    }
    if (++socket.messageCount > 30) return socket.close(1008);
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (!message || typeof message !== 'object') return;
    const {room, player} = socket;
    if (!player) {
      if (['create', 'join', 'resume'].includes(message.type)) joinRoom(socket, message);
      return;
    }
    if (player.socket !== socket) return;
    if (message.type === 'leave') {
      disconnect(socket, true);
      socket.close();
    } else if (message.type === 'windSettings') {
      if (room.host !== player.slot) return send(socket, {type: 'windSettingsError', message: '対戦設定はホストのみ変更できます。'});
      let windSettings, boatSettings = room.boatSettings, raceFormat = room.raceFormat;
      try { windSettings = validateWindSettings(message.settings); }
      catch { return send(socket, {type: 'windSettingsError', message: '風の設定が範囲外です。'}); }
      if (message.boatSettings !== undefined) {
        try { boatSettings = validateBoatSettings(message.boatSettings); }
        catch { return send(socket, {type: 'windSettingsError', message: '艇の設定が範囲外です。'}); }
      }
      if (message.raceFormat !== undefined) {
        try { raceFormat = validateRaceFormat(message.raceFormat); }
        catch { return send(socket, {type: 'windSettingsError', message: 'レース形式を選択してください。'}); }
      }
      let countdownSeconds = room.countdownSeconds;
      if (message.countdownSeconds !== undefined) {
        try { countdownSeconds = validateCountdownSeconds(message.countdownSeconds); }
        catch { return send(socket, {type: 'windSettingsError', message: 'カウントダウン時間が範囲外です。'}); }
      }
      let startLineAngle = room.startLineAngle;
      if (message.startLineAngle !== undefined) {
        try { startLineAngle = validateStartLineAngle(message.startLineAngle); }
        catch { return send(socket, {type: 'windSettingsError', message: 'スタートラインの角度が範囲外です。'}); }
      }
      let startLineAngleMode = room.startLineAngleMode;
      if (message.startLineAngleMode !== undefined) {
        try { startLineAngleMode = validateStartLineAngleMode(message.startLineAngleMode); }
        catch { return send(socket, {type: 'windSettingsError', message: 'スタートラインの角度の設定方法を選択してください。'}); }
      }
      let upperMark = room.upperMark;
      if (message.upperMark !== undefined) {
        try { upperMark = validateUpperMark(message.upperMark); }
        catch { return send(socket, {type: 'windSettingsError', message: '上マークの設定が範囲外です。'}); }
      }
      const lineChanged = startLineAngle !== room.startLineAngle || startLineAngleMode !== room.startLineAngleMode;
      const markChanged = upperMark.position !== room.upperMark.position || upperMark.mode !== room.upperMark.mode;
      Object.assign(room, {windSettings, boatSettings, raceFormat, countdownSeconds, startLineAngle, startLineAngleMode, upperMark});
      if (room.phase === 'staging' && (lineChanged || markChanged)) {
        startRace(room, true, {
          markLeft: markChanged ? undefined : room.race.markApproach.left,
          startLineAngle: lineChanged ? undefined : room.race.startLineAngle,
        });
      } else publishRoom(room);
    } else if (message.type === 'maneuver' && message.raceId === room.raceId && activeBoat(room, player)) {
      room.race.maneuver(room.race.boats[player.slot]);
    } else if (message.type === 'placeBoat' && room.mode === 'strategy' && room.phase === 'countdown' &&
               now < room.startAt && message.raceId === room.raceId && player.raceId === room.raceId &&
               Number.isInteger(message.slot) && (message.slot === player.slot || room.host === player.slot)) {
      const target = room.seats[message.slot];
      const boat = target && activeBoat(room, target);
      if (boat) room.race.placePrestartBoat(boat, message.x, message.y);
    } else if (message.type === 'prestart' && room.phase === 'countdown' && message.raceId === room.raceId && player.raceId === room.raceId) {
      room.race.prestart(room.race.boats[player.slot],message.mode);
    } else if (message.type === 'pump' && room.phase === 'racing' && message.raceId === room.raceId && player.raceId === room.raceId) {
      room.race.pump(room.race.boats[player.slot]);
    } else if (message.type === 'restart' && room.host === player.slot && message.raceId === room.raceId && ['staging','countdown','racing','results'].includes(room.phase)) {
      const course = room.phase === 'staging' ? {previousStartLineAngle: room.race.startLineAngle} : undefined;
      startRace(room, true, course);
    } else if (message.type === 'begin' && room.phase === 'staging' &&
               room.host === player.slot && message.raceId === room.raceId) {
      startRace(room);
    } else if (room.phase === 'lobby' || room.phase === 'results') {
      if (message.type === 'resetResults' && room.host === player.slot) {
        room.series = createSeries();
        publishRoom(room);
      } else if (message.type === 'start' && room.host === player.slot) {
        startRace(room, room.phase === 'lobby');
      } else if (message.type === 'rematch' && room.phase === 'results' &&
                 room.host === player.slot && message.raceId === room.raceId) {
        startRace(room);
      }
    }
  });
});

setInterval(() => {
  for (const socket of sockets.clients) {
    if (!socket.alive || (!socket.player && Date.now() - socket.connectedAt >= 10_000)) socket.terminate();
    else {
      socket.alive = false;
      socket.ping();
    }
  }
}, 3_000).unref();

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    let changed = false;
    for (const [player] of members(room)) {
      if (player.socket || player.expires > now) continue;
      retireBoat(room, player);
      removePlayer(room, player);
      changed = true;
    }
    if (!members(room).length) {
      rooms.delete(room.code);
      continue;
    }
    if (room.phase === 'countdown') {
      room.race.advanceCountdown((now - room.startAt) / 1000 + room.race.countdownSeconds);
      room.frames = [snapshot(room.race)];
      if (now >= room.startAt) {
        room.phase = 'racing';
        changed = true;
      }
      if (room.phase === 'racing' || now - room.lastCountdownFrameAt >= 100) {
        for (const [player] of members(room)) sendFrames(room, player.socket, 0);
        room.lastCountdownFrameAt = now;
      }
    }
    if (changed) publishRoom(room);
    if (room.phase !== 'racing') continue;

    const {race} = room;
    const target = Math.min(room.tick + 5, Math.floor((now - room.startAt) / tickMs));
    while (room.tick < target && !race.boats.every(race.raceEnded)) {
      room.tick++;
      race.step(room.tick * tickMs / 1000, tickMs / 1000, onlineCourse.width, onlineCourse.height);
    }
    const complete = race.boats.every(race.raceEnded);
    if (complete || (room.tick % 2 === 0 && race.time > room.frames.at(-1).time)) {
      const from = room.frames.length;
      room.frames.push(snapshot(race));
      for (const [player] of members(room)) sendFrames(room, player.socket, from);
    }
    if (complete) {
      recordRace(room.series, room.raceId,
        room.entrants.filter((_, slot) => !race.boats[slot].absent),
        race.boats.filter(boat => !boat.absent));
      room.phase = 'results';
      publishRoom(room);
    }
  }
}, tickMs).unref();

const port = Number(process.env.PORT ?? 8080);
server.listen(port, process.env.HOST ?? '0.0.0.0', () => {
  console.log('Course Race listening on port %s', server.address().port);
});
