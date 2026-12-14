'use strict';

function setupOnline({onRoom, onFrames, onCountdown, onConnection, onLeave, getMode, getWindSettings, getBoatSettings, getRaceFormat, getCountdownSeconds, getStartLineAngle, getStartLineAngleMode, getUpperMark, onWindSettingsError}) {
  const form = document.getElementById('roomForm');
  const name = document.getElementById('playerName');
  const create = document.getElementById('roomCreate');
  const formTitle = document.getElementById('roomFormTitle');
  const status = document.getElementById('roomStatus');
  const lobby = document.getElementById('roomLobby');
  const players = document.getElementById('roomPlayers');
  const start = document.getElementById('roomStart');
  const invitation = document.getElementById('inviteLink');
  const shareInvite = document.getElementById('shareInvite');
  const storageKey = 'course-race-room';
  let socket, session, room, retry, pending, connected = false;
  let invitedCode = null;
  let disconnectCurrent;

  function setInvitation(roomCode) {
    invitedCode = roomCode;
    create.value = roomCode ? 'join' : 'create';
    create.textContent = roomCode ? '参加する' : 'ルームを作る';
    formTitle.textContent = roomCode ? 'ルームへの参加' : 'ルームの作成';
  }

  function saveSession(value) {
    session = value;
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }

  function inviteUrl(roomCode, mode) {
    const url = new URL(location.href);
    url.searchParams.set('room', roomCode);
    if (mode === 'strategy') url.searchParams.set('mode', mode);
    else url.searchParams.delete('mode');
    return url;
  }

  function send(message) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  function render() {
    lobby.hidden = !session;
    form.hidden = Boolean(session);
    formTitle.hidden = Boolean(session);
    for (const button of form.querySelectorAll('button')) button.disabled = Boolean(pending);
    if (!room) return;
    const me = room.players.find(player => player.slot === room.slot);
    const waiting = room.phase === 'lobby' || room.phase === 'results';
    start.hidden = !waiting || !me?.host;
    start.disabled = !connected || room.players.length < (room.mode === 'strategy' ? 1 : 2) ||
      room.players.some(player => !player.connected);
    start.textContent = room.phase === 'results' ? '再戦開始' : 'レース開始';

    invitation.value = inviteUrl(room.code, room.mode).href;
    shareInvite.hidden = typeof navigator.share !== 'function';
    document.getElementById('roomTitle').textContent = 'ルーム ' + room.code + '（参加受付は作成から3分間）';
    players.replaceChildren(...room.players.map(player => {
      const item = document.createElement('li');
      const flags = [
        player.slot === room.slot && '自分',
        player.host && 'ホスト',
        !player.connected ? '再接続待ち' : waiting && '参加中',
      ].filter(Boolean);
      item.textContent = player.name + (flags.length ? '（' + flags.join('・') + '）' : '');
      return item;
    }));
    if (waiting && room.mode !== 'strategy' && room.players.length < 5) {
      const item = document.createElement('li');
      item.textContent = 'CPU ' + (5 - room.players.length) + '艇';
      players.append(item);
    }
  }

  function refreshStatus() {
    if (!room || !connected) return;
    const phase = room.phase;
    const seconds = Math.max(1, Math.ceil((room.countdownUntil - performance.now()) / 1000));
    const message = phase === 'countdown' ? 'スタートまで ' + seconds + ' 秒' :
      phase === 'racing' ? 'レース中' :
      phase === 'staging' ? 'ホストのレース開始を待っています。' :
      phase === 'results' ? 'レース終了。ホストが「もう一度レース」を押すと再戦できます。' :
      (room.mode === 'strategy' ? '1人からホストが開始できます。' : '2人以上が参加し、全員が接続していればホストが開始できます。');
    if (status.textContent !== message) {
      status.textContent = message;
      if (phase === 'countdown') onCountdown(seconds);
    }
  }

  function closeRoom(message) {
    clearTimeout(retry);
    if (socket) {
      const previous = socket;
      socket = null;
      previous.close();
    }
    const wasInRoom = Boolean(session);
    pending = null;
    room = null;
    connected = false;
    saveSession(null);
    if (wasInRoom) {
      const url = new URL(location.href);
      url.searchParams.delete('room');
      url.searchParams.delete('mode');
      history.replaceState(null, '', url);
      setInvitation(null);
      onLeave();
    }
    status.textContent = message;
    render();
  }

  function connect(request) {
    if (!['http:', 'https:'].includes(location.protocol)) {
      status.textContent = 'オンライン対戦は、対戦サーバーのURLから開いてください。';
      return;
    }
    pending = request;
    render();
    status.textContent = session ? '再接続中…' : '対戦サーバーに接続中…';
    const url = new URL('/race-socket', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new WebSocket(url);
    socket = current;
    const timeout = setTimeout(() => {
      if (current === socket && !connected) current.close();
    }, 5000);
    function markReady() {
      clearTimeout(timeout);
      pending = null;
      if (!connected) {
        connected = true;
        onConnection(true);
      }
    }
    current.addEventListener('open', () => {
      if (current === socket) send(request);
    });
    current.addEventListener('message', event => {
      if (current !== socket) return;
      const message = JSON.parse(event.data);
      if (message.type === 'joined') {
        saveSession({code: message.code, token: message.token});
        history.replaceState(null, '', inviteUrl(session.code, message.mode));
      } else if (message.type === 'room') {
        const initial = !room;
        room = {...message, countdownUntil: performance.now() + message.countdownMs};
        const awaitingFrame = !connected && room.phase !== 'lobby';
        onRoom(room, initial, !awaitingFrame);
        if (!awaitingFrame) markReady();
        render();
        refreshStatus();
      } else if (message.type === 'frames') {
        if (onFrames(message) && !connected) {
          markReady();
          render();
          refreshStatus();
        }
      } else if (message.type === 'expired') {
        closeRoom('復帰期限が切れたか、ルームが終了しました。');
      } else if (message.type === 'error') {
        closeRoom(message.message);
      } else if (message.type === 'windSettingsError') {
        status.textContent = message.message;
        onWindSettingsError?.(message.message);
      }
    });
    function handleClose(event) {
      clearTimeout(timeout);
      if (current !== socket) return;
      if (event?.code === 4001) {
        closeRoom('この艇は別の画面で接続されました。');
        return;
      }
      socket = null;
      connected = false;
      pending = null;
      render();
      if (session) {
        onConnection(false);
        status.textContent = '接続が切れました。再接続中…';
        retry = setTimeout(() => connect({type: 'resume', ...session}), 1000);
      } else {
        status.textContent = '対戦サーバーに接続できませんでした。';
      }
    }
    disconnectCurrent = () => {
      if (!session || current !== socket) return;
      handleClose();
      current.close();
    };
    current.addEventListener('close', handleClose);
  }

  window.addEventListener('offline', () => disconnectCurrent?.());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const type = invitedCode ? 'join' : 'create';
    if (!name.value.trim()) {
      status.textContent = '自艇の名前を入力してください。';
      return;
    }
    connect({type, name: name.value.trim(), code: invitedCode ?? '',
      ...(type === 'create' ? {mode: getMode?.(), windSettings: getWindSettings?.(), boatSettings: getBoatSettings?.(), raceFormat: getRaceFormat?.(), countdownSeconds: getCountdownSeconds?.(), startLineAngle: getStartLineAngle?.(), startLineAngleMode: getStartLineAngleMode?.(), upperMark: getUpperMark?.()} : {})});
  });
  start.addEventListener('click', () => send({type: 'start'}));
  function leave() {
    send({type: 'leave'});
    closeRoom('');
    const url = new URL(location.href);
    url.searchParams.delete('room');
    url.searchParams.delete('mode');
    history.replaceState(null, '', url);
    setInvitation(null);
  }
  shareInvite.addEventListener('click', async () => {
    if (!room || shareInvite.disabled) return;
    shareInvite.disabled = true;
    try {
      await navigator.share({url: invitation.value});
    } catch (error) {
      if (error.name !== 'AbortError') {
        status.textContent = '共有メニューを開けませんでした。「コピー」で招待リンクを送れます。';
      }
    } finally {
      shareInvite.disabled = false;
    }
  });
  document.getElementById('copyInvite').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(invitation.value);
      status.textContent = '招待リンクをコピーしました。';
    } catch {
      invitation.focus();
      invitation.select();
      status.textContent = '選択した招待リンクをコピーしてください。';
    }
  });
  let previousPhase;
  setInterval(() => {
    if (room?.phase === 'countdown' || room?.phase !== previousPhase) refreshStatus();
    previousPhase = room?.phase;
  }, 200);

  const invited = new URL(location.href).searchParams.get('room')?.toUpperCase();
  if (/^[\dA-F]{8}$/.test(invited ?? '')) {
    setInvitation(invited);
  }
  try {
    const stored = JSON.parse(sessionStorage.getItem(storageKey));
    if (stored?.code === invited && stored?.token) {
      saveSession(stored);
      connect({type: 'resume', ...stored});
    }
  } catch {}
  return {prestart: (raceId, mode) => send({type: 'prestart', raceId, mode}),pump: raceId => send({type: 'pump', raceId}),maneuver: raceId => send({type: 'maneuver', raceId}),
    placeBoat: (raceId, slot, x, y) => send({type: 'placeBoat', raceId, slot, x, y}),
    begin: raceId => send({type: 'begin', raceId}),
    restart: raceId => send({type: 'restart', raceId}),
    setWindSettings: (settings, boatSettings, raceFormat, countdownSeconds, startLineAngle, startLineAngleMode, upperMark) => send({type: 'windSettings', settings, boatSettings, raceFormat, countdownSeconds, startLineAngle, startLineAngleMode, upperMark}),
    resetResults: () => send({type: 'resetResults'}),
    rematch: raceId => send({type: 'rematch', raceId}), leave};
}
