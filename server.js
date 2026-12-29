import express from "express";
import { createServer } from "node:http";
import { Server } from "socket.io";
import { fileURLToPath } from "node:url";
import path from "node:path";

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);
const port = process.env.PORT || 3000;
const publicDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
const rooms = new Map();

app.use(express.static(publicDirectory));

app.get("/api/config", (_request, response) => {
  response.set("Cache-Control", "no-store").json({
    supabaseUrl: process.env.VITE_SUPABASE_URL || "",
    supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY || "",
  });
});

app.get("/auth/callback", (_request, response) => {
  response.sendFile(path.join(publicDirectory, "index.html"));
});

function freshGame() {
  return { board: Array(9).fill(null), turn: "X", winner: null };
}

function gameWinner(board) {
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];

  for (const [a, b, c] of lines) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }

  return board.every(Boolean) ? "draw" : null;
}

function sendGame(roomCode) {
  const room = rooms.get(roomCode);
  if (room) io.to(roomCode).emit("game-state", room.game);
}

function leaveRoom(socket) {
  const roomCode = socket.data.roomCode;
  if (!roomCode) return;

  const room = rooms.get(roomCode);
  socket.data.roomCode = null;
  socket.leave(roomCode);
  if (!room) return;

  room.users.delete(socket.id);
  socket.to(roomCode).emit("peer-left");
  if (room.users.size === 0) {
    rooms.delete(roomCode);
    return;
  }

  room.game = freshGame();
  sendGame(roomCode);
}

io.on("connection", (socket) => {
  socket.on("join-room", ({ room: requestedRoom, name: requestedName } = {}) => {
    if (socket.data.roomCode) {
      socket.emit("room-error", "Leave your current room before joining another.");
      return;
    }

    const roomCode = String(requestedRoom || "").trim().toLowerCase();
    const name = String(requestedName || "").trim().slice(0, 24) || "Guest";
    if (!/^[a-z0-9_-]{3,20}$/.test(roomCode)) {
      socket.emit("room-error", "Room name must be 3–20 letters, numbers, dashes, or underscores.");
      return;
    }

    let room = rooms.get(roomCode);
    if (room?.users.size >= 2) {
      socket.emit("room-error", "That room is full. Try another room name.");
      return;
    }
    if (!room) {
      room = { users: new Map(), game: freshGame() };
      rooms.set(roomCode, room);
    }

    const mark = room.users.size === 0 ? "X" : "O";
    const peer = room.users.size
      ? [...room.users.entries()].map(([id, user]) => ({ id, ...user }))[0]
      : null;
    room.users.set(socket.id, { name, mark });
    socket.data.roomCode = roomCode;
    socket.join(roomCode);

    socket.emit("room-joined", {
      room: roomCode,
      playerMark: mark,
      peer,
      game: room.game,
    });
    if (peer) {
      socket.to(roomCode).emit("peer-joined", { id: socket.id, name, mark });
    }
    sendGame(roomCode);
  });

  socket.on("signal", ({ to, data } = {}) => {
    const roomCode = socket.data.roomCode;
    const room = roomCode && rooms.get(roomCode);
    const recipient = to && io.sockets.sockets.get(to);
    if (!room || !room.users.has(socket.id) || !room.users.has(to) || !recipient) return;
    recipient.emit("signal", { from: socket.id, data });
  });

  socket.on("game-move", (index) => {
    const roomCode = socket.data.roomCode;
    const room = roomCode && rooms.get(roomCode);
    const player = room?.users.get(socket.id);
    if (!player || !Number.isInteger(index) || index < 0 || index > 8) return;
    if (room.game.winner || room.game.turn !== player.mark || room.game.board[index]) return;

    room.game.board[index] = player.mark;
    room.game.winner = gameWinner(room.game.board);
    room.game.turn = player.mark === "X" ? "O" : "X";
    sendGame(roomCode);
  });

  socket.on("game-reset", () => {
    const roomCode = socket.data.roomCode;
    const room = roomCode && rooms.get(roomCode);
    if (!room?.users.has(socket.id)) return;
    room.game = freshGame();
    sendGame(roomCode);
  });

  socket.on("leave-room", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));
});

httpServer.listen(port, () => {
  console.log(`AR 129 is running at http://localhost:${port}`);
});
