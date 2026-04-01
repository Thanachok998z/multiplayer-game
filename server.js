const express = require("express");
const app = express();
const http = require("http").createServer(app);

const io = require("socket.io")(http, {
  cors: { origin: "*" },
});

app.use(express.static("public"));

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

// ---------- MARKET ----------
let marketMode = false;
let sellRound = 0;
const maxSellRound = 3;

let currentPrice = 0;
let soldThisRound = {};

let playerTickets = {}; // id: จำนวนตั๋ว
let playerMoney = {};   // id: เงิน

const zones = ["A","B","C","D","E","F","G","H"];
const concerts = ["Happy Bird Day","Baby Monster","Bing Pack"];

// ---------- PRICE ----------
function getRandomPrice() {
  let rand = Math.random();

  if (rand < 0.7) {
    return Math.floor(Math.random() * 2000) + 3000; // 3000-5000
  } else {
    return Math.floor(Math.random() * 119000) + 1000; // 1000-120000
  }
}

function getDumpPrice() {
  return Math.floor(Math.random() * 700) + 100; // 100-800
}

// ---------- GAME ----------
function newRound() {
  if (round >= maxRound) {
    io.emit("end_game", winners);

    startMarket(); // 🔥 เข้า market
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

// ---------- MARKET ----------
function startMarket() {
  marketMode = true;
  sellRound = 0;

  io.emit("market_start");

  nextSellRound();
}

function nextSellRound() {
  if (sellRound >= maxSellRound) {
    endMarket();
    return;
  }

  sellRound++;
  currentPrice = getRandomPrice();
  soldThisRound = {};

  io.emit("market_round", {
    round: sellRound,
    price: currentPrice,
  });
}

function endMarket() {
  for (let id in playerTickets) {
    let remaining = playerTickets[id];

    if (remaining > 0) {
      let dump = getDumpPrice();
      let money = remaining * dump;

      playerMoney[id] = (playerMoney[id] || 0) + money;
    }
  }

  io.emit("market_end", playerMoney);
}

// ---------- SOCKET ----------
io.on("connection", (socket) => {

  // JOIN
  socket.on("join", (name) => {
    players.push({ id: socket.id, name, ready: false });
    io.emit("players", players);
  });

  // READY
  socket.on("player_ready", (ready) => {
    const p = players.find(x => x.id === socket.id);
    if (p) {
      p.ready = ready;
      io.emit("players", players);
    }
  });

  // START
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
          playerTickets = {};
          playerMoney = {};

          newRound();
        }
      }, 1000);
    }
  });

  // PICK SEAT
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

  // PAYMENT SUCCESS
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

    // 🎟️ เพิ่มตั๋ว
    if (!playerTickets[socket.id]) playerTickets[socket.id] = 0;
    playerTickets[socket.id]++;

    io.emit("seat_taken", data);

    setTimeout(newRound, 500);
  });

  // PAYMENT FAIL
  socket.on("payment_fail", () => {
    if (socket.currentSeatKey) {
      delete lockedSeats[socket.currentSeatKey];
    }
    payingSeat = null;
    io.emit("payment_cancel");
  });

  // SELL TICKET
  socket.on("sell_ticket", () => {
    if (!marketMode) return;

    let id = socket.id;

    if (!soldThisRound[id]) soldThisRound[id] = 0;

    if (soldThisRound[id] >= 3) {
      socket.emit("sell_limit");
      return;
    }

    if (!playerTickets[id] || playerTickets[id] <= 0) {
      socket.emit("no_ticket");
      return;
    }

    soldThisRound[id]++;
    playerTickets[id]--;

    let money = currentPrice;
    playerMoney[id] = (playerMoney[id] || 0) + money;

    socket.emit("sell_success", {
      price: currentPrice,
      total: playerMoney[id],
      remaining: playerTickets[id]
    });
  });

  // RESET
  socket.on("reset_game", () => {
    players = [];
    gameStarted = false;
    round = 0;
    takenSeats = [];
    payingSeat = null;
    winners = [];
    lockedSeats = {};

    marketMode = false;
    sellRound = 0;
    playerTickets = {};
    playerMoney = {};

    io.emit("reset_all");
  });
});

// ---------- START ----------
const PORT = process.env.PORT || 4009;
http.listen(PORT, () => {
  console.log("Server running on " + PORT);
});