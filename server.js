const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const MAX_PLAYERS_PER_ROOM = 15;

// rooms: Map<roomId, Map<playerId, ws>>
const rooms = new Map();

const wss = new WebSocketServer({ port: PORT });

console.log(`[Servidor Blockratch] Corriendo en puerto ${PORT}`);

wss.on('connection', (ws) => {
  let myRoom = null;
  let myPlayerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    const { type, room, playerId, data, to } = msg;

    // --- JOIN / CREATE ---
    if (type === 'join' || type === 'create') {
      if (!room || !playerId) return;

      // Create room if it doesn't exist
      if (!rooms.has(room)) rooms.set(room, new Map());
      const roomMap = rooms.get(room);

      // Check capacity
      if (roomMap.size >= MAX_PLAYERS_PER_ROOM) {
        ws.send(JSON.stringify({ type: 'error', message: 'Sala llena (máx 15 jugadores)' }));
        return;
      }

      // Register player
      myRoom = room;
      myPlayerId = playerId;
      roomMap.set(playerId, ws);

      console.log(`[+] ${playerId} entró a sala "${room}" (${roomMap.size}/${MAX_PLAYERS_PER_ROOM})`);

      // Notify everyone else in the room
      broadcast(room, { type: 'join', room, playerId }, playerId);

      // Send current player list to the new player
      ws.send(JSON.stringify({
        type: 'player_list',
        room,
        players: [...roomMap.keys()]
      }));
      return;
    }

    // --- DATA ---
    if (type === 'data') {
      if (!myRoom || !myPlayerId) return;
      const packet = { type: 'data', room: myRoom, from: myPlayerId, data };

      if (to) {
        // Send to specific player
        const roomMap = rooms.get(myRoom);
        const target = roomMap?.get(to);
        if (target && target.readyState === 1) {
          packet.to = to;
          target.send(JSON.stringify(packet));
        }
      } else {
        // Broadcast to everyone except sender
        broadcast(myRoom, packet, myPlayerId);
      }
      return;
    }

    // --- LEAVE ---
    if (type === 'leave') {
      handleLeave();
    }
  });

  ws.on('close', handleLeave);
  ws.on('error', () => handleLeave());

  function handleLeave() {
    if (!myRoom || !myPlayerId) return;
    const roomMap = rooms.get(myRoom);
    if (roomMap) {
      roomMap.delete(myPlayerId);
      console.log(`[-] ${myPlayerId} salió de sala "${myRoom}" (${roomMap.size}/${MAX_PLAYERS_PER_ROOM})`);
      if (roomMap.size === 0) {
        rooms.delete(myRoom);
        console.log(`[x] Sala "${myRoom}" eliminada (vacía)`);
      } else {
        broadcast(myRoom, { type: 'leave', room: myRoom, playerId: myPlayerId });
      }
    }
    myRoom = null;
    myPlayerId = null;
  }
});

function broadcast(room, msg, excludeId = null) {
  const roomMap = rooms.get(room);
  if (!roomMap) return;
  const json = JSON.stringify(msg);
  for (const [pid, client] of roomMap) {
    if (pid !== excludeId && client.readyState === 1) {
      client.send(json);
    }
  }
}
