const express = require("express");
const app = express();
const http = require("http").createServer(app);
const io = require("socket.io")(http);

app.use(express.static("public"));

let players = [];
let gameStarted = false;

let round = 0;
let maxRound = 7;

let current = {};
let payingSeat = null;
let takenSeats = [];
let winners = [];

const zones = ["A", "B", "C", "D", "E", "F"];
const concerts = ["Happy Bird Day", "Baby Monster", "Bing Pack"];

function newRound() {
  if (round >= maxRound) {
    io.emit("end_game", winners);
    return;
  }

  round++;
  payingSeat = null;

  current = {
    concert: concerts[Math.floor(Math.random() * 3)],
    zone: zones[Math.floor(Math.random() * 6)],
    seat: Math.floor(Math.random() * 10) + 1,
  };

  io.emit("target", { round, ...current });
}

io.on("connection", (socket) => {
  socket.on("join", (name) => {
    players.push({ id: socket.id, name });
    io.emit("players", players);
  });

  socket.on("start_game", () => {
    if (!gameStarted) {
      gameStarted = true;

      let c = 3;
      let i = setInterval(() => {
        io.emit("countdown", c);
        c--;

        if (c < 0) {
          clearInterval(i);
          io.emit("start_select");
          round = 0;
          takenSeats = [];
          winners = [];
          newRound();
        }
      }, 1000);
    }
  });

  socket.on("pick_seat", (data) => {
    if (payingSeat) {
      socket.emit("waiting");
      return;
    }

    if (takenSeats.find((s) => s.zone === data.zone && s.seat === data.seat)) {
      socket.emit("taken");
      return;
    }

    if (
      data.concert === current.concert &&
      data.zone === current.zone &&
      data.seat === current.seat
    ) {
      payingSeat = data;

      socket.emit("start_payment", data);
      socket.broadcast.emit("seat_paying", data);
    } else {
      socket.emit("wrong");
    }
  });

  socket.on("payment_success", (data) => {
    const player = players.find((p) => p.id === socket.id);

    winners.push({
      name: player?.name || "Unknown",
      concert: data.concert,
      zone: data.zone,
      seat: data.seat,
    });

    takenSeats.push({ zone: data.zone, seat: data.seat });

    io.emit("seat_taken", data);

    setTimeout(() => newRound(), 1500);
  });

  socket.on("payment_fail", () => {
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

    io.emit("reset_all");
  });
});

// 🔥 สำคัญ (deploy)
const PORT = process.env.PORT || 4000;
http.listen(PORT, () => console.log("running on " + PORT));
