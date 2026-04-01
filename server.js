const express = require("express");
const app = express();
const http = require("http").createServer(app);

// 🔥 สำคัญสำหรับ Render
const io = require("socket.io")(http, {
  cors: {
    origin: "*",
  },
});

app.use(express.static("public"));

// 🔥 health check
app.get("/", (req, res) => {
  res.send("Server is running 🚀");
});

// ---------- DATA ----------
let players = [];
let gameStarted = false;

let round = 0;
const maxRound = 7;

let current = {};
let payingSeat = null;

let takenSeats = [];
let winners = [];

let lockedSeats = {};

const zones = ["A","B","C","D","E","F","G","H"];
const concerts = ["Happy Bird Day","Baby Monster","Bing Pack"];

// ---------- NEW ROUND ----------
function newRound() {
  if (round >= maxRound) {
    io.emit("end_game", winners);
    return;
  }

  round++;
  payingSeat = null;

  current = {
    concert: concerts[Math.floor(Math.random()*concerts.length)],
    zone: zones[Math.floor(Math.random()*zones.length)],
    seat: Math.floor(Math.random()*100)+1
  };

  io.emit("target", { round, ...current });
}

// ---------- SOCKET ----------
io.on("connection", (socket) => {

  socket.on("join", (name) => {
    players.push({ id: socket.id, name, ready: false });
    io.emit("players", players);
  });

  socket.on("player_ready", (ready) => {
    const p = players.find(x => x.id === socket.id);
    if (p) {
      p.ready = ready;
      io.emit("players", players);
    }
  });

  socket.on("start_game", () => {
    if (!gameStarted) {
      gameStarted = true;

      let count = 3;
      let interval = setInterval(() => {
        io.emit("countdown", count);
        count--;

        if (count < 0) {
          clearInterval(interval);

          io.emit("start_select");

          round = 0;
          takenSeats = [];
          winners = [];
          lockedSeats = {};

          newRound();
        }
      }, 1000);
    }
  });

  socket.on("pick_seat", (data) => {
    const key = data.concert+"-"+data.zone+"-"+data.seat;

    if (payingSeat) return socket.emit("waiting");

    if (takenSeats.find(s =>
      s.concert===data.concert &&
      s.zone===data.zone &&
      s.seat===data.seat
    )) return socket.emit("taken");

    if (lockedSeats[key]) return socket.emit("taken");

    if (
      data.concert===current.concert &&
      data.zone===current.zone &&
      data.seat===current.seat
    ) {
      lockedSeats[key] = true;
      payingSeat = data;
      socket.currentSeatKey = key;

      socket.emit("start_payment", data);
      socket.broadcast.emit("seat_paying", data);

    } else {
      socket.emit("wrong");
    }
  });

  socket.on("payment_success", (data) => {
    const key = data.concert+"-"+data.zone+"-"+data.seat;

    const player = players.find(p => p.id === socket.id);

    winners.push({
      name: player?.name || "Unknown",
      ...data
    });

    takenSeats.push(data);
    lockedSeats[key] = true;
    payingSeat = null;

    io.emit("seat_taken", data);

    setTimeout(newRound, 500);
  });

  socket.on("payment_fail", () => {
    if (socket.currentSeatKey) {
      delete lockedSeats[socket.currentSeatKey];
    }
    payingSeat = null;
    io.emit("payment_cancel");
  });

  socket.on("reset_game", () => {
    players = [];
    gameStarted = false;
    round = 0;
    takenSeats = [];
    payingSeat = null;
    winners = [];
    lockedSeats = {};
    io.emit("reset_all");
  });
});

// ---------- START ----------
const PORT = process.env.PORT || 4009;
http.listen(PORT, () => {
  console.log("Server running on " + PORT);
});