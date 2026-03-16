/* ═══════════════════════════════════════════════
   HUKUM CARD GAME — app.js
   Block 1 + Block 2 + Block 3 (all bugs fixed)
═══════════════════════════════════════════════ */

const firebaseConfig = {
  apiKey:            "AIzaSyAk_DasWcBE9iSZ8LtNAaa-UHQinaP8lzE",
  authDomain:        "hukum-game-86ae3.firebaseapp.com",
  databaseURL:       "https://hukum-game-86ae3-default-rtdb.firebaseio.com",
  projectId:         "hukum-game-86ae3",
  storageBucket:     "hukum-game-86ae3.firebasestorage.app",
  messagingSenderId: "375305208543",
  appId:             "1:375305208543:web:22cfa034ef078bae5c1f6a"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

const state = {
  playerName:         "",
  playerId:           null,
  roomCode:           "",
  mySeat:             null,
  isReady:            false,
  roomRef:            null,
  zorPicked:          false,
  isZorWinner:        false,
  dealerPanelShown:   false,
  gameStarted:        false,   // prevents checkAllReady firing twice
  shuffleStarted:     false,   // prevents startShufflePhase firing twice
  dealerPickHandled:  false,   // kept for reset compatibility
};
state.playerId = "P" + Math.random().toString(36).slice(2, 8).toUpperCase();

// Warn before refresh/close — triggers as soon as player has a seat or is in a game
window.addEventListener("beforeunload", (e) => {
  if (state.mySeat || state.gameStarted) {
    e.preventDefault();
    e.returnValue = "You are in a game! If you leave, your seat will be lost.";
    return e.returnValue;
  }
});

function showToast(msg, type = "") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast" + (type ? " " + type : "");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.className = "toast hidden"; }, 3200);
}

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}

document.getElementById("btn-create-room").addEventListener("click", () => {
  const name = document.getElementById("input-player-name").value.trim();
  if (!name) { showToast("Please enter your name first.", "error"); return; }
  state.playerName = name;
  createRoom(generateRoomCode());
});

document.getElementById("btn-join-room").addEventListener("click", () => {
  const name = document.getElementById("input-player-name").value.trim();
  const code = document.getElementById("input-room-code").value.trim().toUpperCase();
  if (!name) { showToast("Please enter your name first.", "error"); return; }
  if (!code)  { showToast("Please enter a room code.", "error"); return; }
  state.playerName = name;
  joinRoom(code);
});

function createRoom(code) {
  const roomRef = db.ref("rooms/" + code);
  roomRef.once("value").then(snap => {
    if (snap.exists()) { showToast("Code collision! Trying another…"); createRoom(generateRoomCode()); return; }
    roomRef.set({
      code, createdAt: Date.now(), phase: "lobby",
      seats: { top: null, bottom: null, left: null, right: null }
    }).then(() => {
      state.roomCode = code; state.roomRef = roomRef;
      enterTableScreen(code); listenToRoom(roomRef);
    });
  });
}

function joinRoom(code) {
  const roomRef = db.ref("rooms/" + code);
  roomRef.once("value").then(snap => {
    if (!snap.exists()) { showToast("Room '" + code + "' not found. Check the code.", "error"); return; }
    const room = snap.val();
    if (room.phase !== "lobby") { showToast("Game already started in that room!", "error"); return; }
    const takenCount = Object.values(room.seats).filter(v => v !== null).length;
    if (takenCount >= 4) { showToast("That room is full (4/4 players).", "error"); return; }
    state.roomCode = code; state.roomRef = roomRef;
    enterTableScreen(code); listenToRoom(roomRef);
  });
}

function enterTableScreen(code) {
  document.getElementById("display-room-code").textContent = code;
  showScreen("screen-table");
  showToast("Joined room " + code + "! Pick a seat.", "success");
}

function listenToRoom(roomRef) {
  roomRef.on("value", snap => {
    if (!snap.exists()) return;
    const room = snap.val();
    renderSeats(room.seats);
    updatePhaseDisplay(room.phase);
    checkAllReady(room.seats);
    if (room.teamNames) updateTeamLabels(room.teamNames);
  });
}

const SEAT_POSITIONS = ["top", "bottom", "left", "right"];

function renderSeats(seats) {
  SEAT_POSITIONS.forEach(pos => {
    const player   = seats[pos];
    const nameEl   = document.getElementById("name-"   + pos);
    const statusEl = document.getElementById("status-" + pos);
    const pickBtn  = document.getElementById("pick-"   + pos);
    const handEl   = document.getElementById("hand-"   + pos);
    if (player) {
      nameEl.textContent   = player.name || "Player";
      statusEl.textContent = player.ready ? "✔ Ready" : "Sitting…";
      statusEl.style.color = player.ready ? "#4caf50" : "";
      if (pickBtn) pickBtn.classList.add("taken");
      if (pos !== "bottom" && handEl && !state.dealingStarted) {
        handEl.innerHTML = "";
        for (let i = 0; i < 13; i++) { const c = document.createElement("div"); c.className = "card-back-mini"; handEl.appendChild(c); }
      }
    } else {
      nameEl.textContent = "Empty"; statusEl.textContent = "—"; statusEl.style.color = "";
      if (pickBtn) pickBtn.classList.remove("taken");
      // Don't wipe dealt cards if dealing has already started
      if (handEl && !state.dealingStarted) handEl.innerHTML = "";
    }
  });
  if (state.mySeat) {
    const myNameEl = document.getElementById("name-" + state.mySeat);
    if (myNameEl) myNameEl.textContent = state.playerName + " (You)";
  }
}

SEAT_POSITIONS.forEach(pos => {
  const btn = document.getElementById("pick-" + pos);
  if (!btn) return;
  btn.addEventListener("click", () => takeSeat(pos));
});

function takeSeat(pos) {
  if (!state.roomRef) { showToast("Not in a room yet!", "error"); return; }
  if (state.mySeat)   { showToast("You're already seated at: " + state.mySeat); return; }
  const seatRef = state.roomRef.child("seats/" + pos);
  seatRef.transaction(current => {
    if (current !== null) return;
    return { id: state.playerId, name: state.playerName, ready: false };
  }).then(result => {
    if (result.committed) {
      state.mySeat = pos;
      showToast("You sat at the " + pos + " seat!", "success");
      const overlay = document.getElementById("seat-overlay");
      if (overlay) overlay.style.display = "none";
      document.getElementById("btn-ready").disabled = false;
      document.getElementById("action-hint").textContent = "Click 'I'm Ready' when you're set to play!";
      seatRef.onDisconnect().set(null);
      showTeamNameOverlay(pos);
    } else {
      showToast("Seat taken just now! Try another.", "error");
    }
  });
}

document.getElementById("btn-ready").disabled = true;
document.getElementById("btn-ready").addEventListener("click", () => {
  if (!state.mySeat) { showToast("Pick a seat first!"); return; }
  if (state.isReady) { showToast("You're already ready!"); return; }
  state.isReady = true;
  state.roomRef.child("seats/" + state.mySeat + "/ready").set(true);
  document.getElementById("btn-ready").disabled = true;
  document.getElementById("btn-ready").textContent = "✔ Ready!";
  document.getElementById("action-hint").textContent = "Waiting for others to get ready…";
  showToast("Marked as ready!", "success");
});

/* ─────────────────────────────────────────────
   TEAM NAMING
   Triggered right after a player takes a seat.
   Both teammates see the input; first to submit wins (transaction).
───────────────────────────────────────────────*/
function showTeamNameOverlay(seat) {
  const teamKey   = ["top","bottom"].includes(seat) ? "tb" : "lr";
  const teamLabel = teamKey === "tb" ? "Top / Bottom" : "Left / Right";

  // If team name already set by partner — just update label silently
  state.roomRef.child("teamNames/" + teamKey).once("value").then(snap => {
    if (snap.exists()) {
      updateTeamLabels({ [teamKey]: snap.val() });
      return;
    }

    // Show overlay
    const ov    = document.getElementById("team-name-overlay");
    const lbl   = document.getElementById("team-name-label");
    const inp   = document.getElementById("team-name-input");

    lbl.textContent = "Name your team (" + teamLabel + "):";
    inp.value = "";
    ov.classList.remove("hidden");
    inp.focus();

    // Clone buttons to wipe old listeners (safe re-entry)
    ["team-name-submit","team-name-skip"].forEach(id => {
      const old = document.getElementById(id);
      const fresh = old.cloneNode(true);
      old.parentNode.replaceChild(fresh, old);
    });

    function submitName() {
      const name = document.getElementById("team-name-input").value.trim();
      if (!name) { showToast("Enter a team name!", "error"); return; }
      state.roomRef.child("teamNames/" + teamKey).transaction(current => {
        if (current !== null) return; // partner already set it — abort
        return name;
      }).then(result => {
        document.getElementById("team-name-overlay").classList.add("hidden");
        if (result.committed) {
          showToast("Team name set: " + name + "! 🎉", "success");
        } else {
          showToast("Your partner already named the team!", "");
        }
      });
    }

    document.getElementById("team-name-submit").addEventListener("click", submitName);
    document.getElementById("team-name-input").addEventListener("keydown", e => {
      if (e.key === "Enter") submitName();
    });
    document.getElementById("team-name-skip").addEventListener("click", () => {
      document.getElementById("team-name-overlay").classList.add("hidden");
    });

    // If partner submits while this overlay is open — auto-close it
    const partnerRef = state.roomRef.child("teamNames/" + teamKey);
    partnerRef.on("value", snap => {
      if (!snap.exists()) return;
      partnerRef.off();
      document.getElementById("team-name-overlay").classList.add("hidden");
      updateTeamLabels({ [teamKey]: snap.val() });
      showToast("Team name: " + snap.val() + " ✅", "success");
    });
  });
}

function updateTeamLabels(teamNames) {
  if (teamNames.tb) {
    const el = document.querySelector("#score-team-tb .team-label");
    if (el) el.textContent = "⬆ " + teamNames.tb;
    state.teamNameTB = teamNames.tb;
  }
  if (teamNames.lr) {
    const el = document.querySelector("#score-team-lr .team-label");
    if (el) el.textContent = teamNames.lr + " ⮕";
    state.teamNameLR = teamNames.lr;
  }
}

// Call this after seats are rendered to refresh score bar with player-name fallbacks
function refreshScoreBarLabels() {
  const tbEl = document.querySelector("#score-team-tb .team-label");
  const lrEl = document.querySelector("#score-team-lr .team-label");
  if (tbEl) tbEl.textContent = "⬆ " + getTeamLabel("tb");
  if (lrEl) lrEl.textContent = getTeamLabel("lr") + " ⮕";
}


/* ─────────────────────────────────────────────
   TEAM LABEL HELPER
   Returns custom team name if set, otherwise
   shows "PlayerA & PlayerB" from seat names.
───────────────────────────────────────────────*/
function getTeamLabel(team) {
  if (team === "tb") {
    if (state.teamNameTB) return state.teamNameTB;
    const t = getSeatName("top");
    const b = getSeatName("bottom");
    return t + " & " + b;
  } else {
    if (state.teamNameLR) return state.teamNameLR;
    const l = getSeatName("left");
    const r = getSeatName("right");
    return l + " & " + r;
  }
}

// FIX: guard so this only fires once
function checkAllReady(seats) {
  if (state.gameStarted) return;
  const players    = Object.values(seats).filter(v => v !== null);
  const readyCount = players.filter(v => v.ready).length;
  const hint       = document.getElementById("action-hint");
  if (players.length < 4) { hint.textContent = `Waiting for players… (${players.length}/4 seated)`; return; }
  hint.textContent = `${readyCount}/4 players ready`;
  if (readyCount === 4) {
    state.gameStarted = true;
    hint.textContent = "All ready! Starting Zor phase…";
    updatePhaseDisplay("Starting…");
    startZorPhase();
  }
}

const PHASE_LABELS = {
  lobby: "Waiting for players…", zor: "Phase 1: Zor (Card Draw)",
  dealing: "Phase 2: Mixing & Cut", rang: "Phase 3: Choose Rang", playing: "Phase 4: Playing",
};
function updatePhaseDisplay(phase) {
  document.getElementById("display-phase").textContent = PHASE_LABELS[phase] || phase;
}

console.log("✅  Hukum app.js loaded. Player ID:", state.playerId);

/* ═══════════════════════════════════════════════
   BLOCK 2 — ZOR PHASE
═══════════════════════════════════════════════ */

const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const SUITS = ['♠','♥','♦','♣'];
const RANK_VALUE = {};
RANKS.forEach((r, i) => RANK_VALUE[r] = i);

function buildDeck() {
  const deck = [];
  for (const suit of SUITS)
    for (const rank of RANKS)
      deck.push({ rank, suit, isRed: suit === '♥' || suit === '♦' });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function startZorPhase() {
  state.roomRef.child("zor").once("value").then(snap => {
    if (!snap.exists()) {
      const deck = buildDeck();
      state.roomRef.child("zor").set({ deck, picks: {} });
    }
    showZorOverlay();
    listenToZorPicks();
  });
}

function showZorOverlay() {
  document.getElementById("zor-overlay").classList.remove("hidden");
  state.roomRef.child("zor/deck").once("value").then(snap => {
    const deck = snap.val();
    if (!deck) return;
    const area = document.getElementById("zor-cards-area");
    area.innerHTML = "";
    deck.forEach((card, i) => {
      const el = document.createElement("div");
      el.className = "zor-card";
      el.dataset.index = i;
      el.innerHTML = `
        <div class="card-inner">
          <div class="card-back-face"></div>
          <div class="card-front ${card.isRed ? 'red' : 'black'}">
            <span class="card-rank">${card.rank}</span>
            <span class="card-suit">${card.suit}</span>
          </div>
        </div>
        <span class="picker-label" id="picker-${i}"></span>
      `;
      el.addEventListener("click", () => onZorCardClick(i, card));
      area.appendChild(el);
    });
  });
}

function onZorCardClick(index, card) {
  if (state.zorPicked) { showToast("You already picked a card!", "error"); return; }
  state.roomRef.child("zor/picks").once("value").then(snap => {
    const picks = snap.val() || {};
    if (Object.values(picks).some(p => p.cardIndex === index)) {
      showToast("That card was just taken! Pick another.", "error"); return;
    }
    state.zorPicked = true;
    state.roomRef.child("zor/picks/" + state.playerId).set({
      cardIndex: index, rank: card.rank, suit: card.suit,
      isRed: card.isRed, name: state.playerName, seat: state.mySeat, value: RANK_VALUE[card.rank]
    });
    showToast("You picked " + card.rank + card.suit + "!", "success");
    disableAllZorCards();
  });
}

function removeZorCard(index) {
  const el = document.querySelector(`.zor-card[data-index="${index}"]`);
  if (el) {
    el.style.transition = "opacity 0.4s, transform 0.4s";
    el.style.opacity = "0";
    el.style.transform = "scale(0.5)";
    setTimeout(() => el.remove(), 400);
  }
}

function disableAllZorCards() {
  document.querySelectorAll(".zor-card").forEach(el => el.classList.add("disabled"));
}

function listenToZorPicks() {
  state.zorResultShown = false;
  state.roomRef.child("zor/picks").off(); // kill any old listener first
  state.roomRef.child("zor/picks").on("value", snap => {
    const picks    = snap.val() || {};
    const pickList = Object.values(picks);
    pickList.forEach(p => removeZorCard(p.cardIndex));
    if (state.zorPicked) disableAllZorCards();

    // How many picks are we waiting for?
    // If tiedSeats is set, only those players pick — otherwise all 4
    const expectedCount = state._tiedSeats ? state._tiedSeats.length : 4;
    document.getElementById("zor-subtitle").textContent =
      pickList.length + "/" + expectedCount + " players have picked…";

    if (pickList.length === expectedCount && !state.zorResultShown) {
      state.zorResultShown = true;
      setTimeout(() => showZorResult(picks), 800);
    }
  });
}

function showZorResult(picks) {
  const pickList = Object.values(picks);
  pickList.sort((a, b) => b.value - a.value);
  const topValue = pickList[0].value;
  const tied     = pickList.filter(p => p.value === topValue);

  if (tied.length > 1) {
    const tiedNames = tied.map(p => p.name).join(" & ");
    document.getElementById("zor-result").classList.remove("hidden");
    document.getElementById("zor-winner-banner").textContent = "🤝 TIE between " + tiedNames + "! Zor restarts for them…";
    document.getElementById("zor-winner-banner").style.color = "#ffaaaa";
    const container = document.getElementById("zor-picked-cards");
    container.innerHTML = "";
    pickList.forEach(p => {
      const isTied = p.value === topValue;
      const div = document.createElement("div");
      div.className = "zor-picked-item";
      div.innerHTML = `
        <div class="big-card ${p.isRed ? 'red' : ''} ${isTied ? 'winner-card' : ''}">
          <span>${p.rank}</span><span>${p.suit}</span>
        </div>
        <span class="picker-name">${p.name} ${isTied ? '🤝' : ''}</span>
      `;
      container.appendChild(div);
    });
    setTimeout(() => restartZorForTied(tied), 3000);
    return;
  }

  const winner         = pickList[0];
  const winnerPlayerId = Object.keys(picks).find(k => picks[k].cardIndex === winner.cardIndex);
  state._tiedSeats = null; // clear — clean winner found
  state.roomRef.child("zorWinner").set({ playerId: winnerPlayerId, name: winner.name, seat: winner.seat, card: winner.rank + winner.suit });

  document.getElementById("zor-result").classList.remove("hidden");
  document.getElementById("zor-winner-banner").textContent = "🏆  " + winner.name + " wins Zor with " + winner.rank + winner.suit + "!";

  const container = document.getElementById("zor-picked-cards");
  container.innerHTML = "";
  pickList.forEach(p => {
    const isWinner = p.cardIndex === winner.cardIndex;
    const div = document.createElement("div");
    div.className = "zor-picked-item";
    div.innerHTML = `
      <div class="big-card ${p.isRed ? 'red' : ''} ${isWinner ? 'winner-card' : ''}">
        <span>${p.rank}</span><span>${p.suit}</span>
      </div>
      <span class="picker-name">${p.name} ${isWinner ? '👑' : ''}</span>
    `;
    container.appendChild(div);
  });

  if (state.dealerPanelShown) return;
  state.dealerPanelShown = true;

  // Dealer is automatic — person to Rang Chooser's left. No picking needed.
  // Set local state now; startShufflePhase will compute dealer from LEFT_OF.
  state.zorWinnerSeat = winner.seat;
  state.zorWinnerName = winner.name;
  state.isZorWinner   = (state.mySeat === winner.seat);

  // Show "Proceeding…" message then go straight to shuffle
  const panel = document.createElement("div");
  panel.className = "dealer-pick-panel";
  panel.id = "waiting-panel";
  const dealerSeat = LEFT_OF[winner.seat];
  const dealerName = getSeatNameFromSeats(dealerSeat);
  panel.innerHTML = `<h3>🏆 ${winner.name} wins Zor!</h3><p>Dealer: <strong>${dealerName}</strong> (left of ${winner.name}). Starting shuffle…</p>`;
  document.getElementById("zor-result").appendChild(panel);

  // Small delay so players can see the result, then start shuffle
  setTimeout(() => startShufflePhase(), 2500);
}

function restartZorForTied(tiedPlayers) {
  const tiedNames = tiedPlayers.map(p => p.name);
  const amITied   = tiedNames.includes(state.playerName);
  if (amITied) state.zorPicked = false;
  state.dealerPanelShown = false;
  state.zorResultShown   = false;
  state._tiedSeats       = tiedPlayers.map(p => p.seat); // track who picks next
  state.roomRef.child("zor/picks").remove();
  state.roomRef.child("zorWinner").remove();
  document.getElementById("zor-result").classList.add("hidden");
  document.getElementById("zor-winner-banner").textContent = "";
  document.getElementById("zor-picked-cards").innerHTML = "";

  state.roomRef.child("zor/deck").once("value").then(snap => {
    const deck = snap.val();
    if (!deck) return;
    const area = document.getElementById("zor-cards-area");
    area.innerHTML = "";
    deck.forEach((card, i) => {
      const el = document.createElement("div");
      el.className = "zor-card";
      el.dataset.index = i;
      el.innerHTML = `
        <div class="card-inner">
          <div class="card-back-face"></div>
          <div class="card-front ${card.isRed ? 'red' : 'black'}">
            <span class="card-rank">${card.rank}</span>
            <span class="card-suit">${card.suit}</span>
          </div>
        </div>
        <span class="picker-label" id="picker-${i}"></span>
      `;
      if (amITied) el.addEventListener("click", () => onZorCardClick(i, card));
      else el.classList.add("disabled");
      area.appendChild(el);
    });
    document.getElementById("zor-subtitle").textContent = tiedNames.join(" & ") + " are picking again…";
    if (amITied) showToast("You tied! Pick again!", "success");
    else showToast("Tie! Waiting for them to repick…", "");
  });
}

// Dealer is automatic (LEFT_OF Rang Chooser) — no pick UI needed

/* ═══════════════════════════════════════════════
   BLOCK 3 — SHUFFLE & CUT PHASE
═══════════════════════════════════════════════ */

let shufflesLeft = 2;

function startShufflePhase() {
  // Guard so this only runs once per round
  if (state.shuffleStarted) return;
  state.shuffleStarted = true;

  // Dealer = person to Rang Chooser's LEFT (automatic, no picking)
  const dealerSeat = LEFT_OF[state.zorWinnerSeat];
  const dealerName = getSeatName(dealerSeat);
  state.dealerSeat = dealerSeat;
  state.dealerName = dealerName;

  // Cutter = Rang Chooser's PARTNER (automatic)
  const PARTNER_MAP = { top:"bottom", bottom:"top", left:"right", right:"left" };
  state.playerCSeat = PARTNER_MAP[state.zorWinnerSeat];

  // Reset shuffle counter — min 1, max 2
  shufflesLeft = 2;
  state.hasShuffledOnce = false; // track minimum 1 shuffle
  document.getElementById("shuffles-left").textContent = 2;
  document.getElementById("btn-shuffle").disabled = false;
  // Done button disabled until dealer shuffles at least once
  document.getElementById("btn-done-shuffle").disabled = true;
  document.getElementById("btn-done-shuffle").title = "You must shuffle at least once first!";

  document.getElementById("zor-overlay").classList.add("hidden");
  document.getElementById("shuffle-overlay").classList.remove("hidden");

  const amIDealer  = state.mySeat === dealerSeat;
  const amIPlayerC = state.mySeat === state.playerCSeat;
  const zorWinner  = { seat: state.zorWinnerSeat, name: state.zorWinnerName };

  state.roomRef.child("shufflePhase").once("value").then(s => {
    if (!s.exists()) {
      state.roomRef.child("shufflePhase").set({
        shufflesLeft: 2, status: "shuffling",
        deck: null, cutNumber: null, tapped: false,
      });
    }
    updateShuffleUI(amIDealer, amIPlayerC, zorWinner);
    listenToShufflePhase(amIDealer, amIPlayerC, zorWinner);
  });
}

function updateShuffleUI(amIDealer, amIPlayerC, zorWinner) {
  if (amIDealer) {
    document.getElementById("shuffle-subtitle").textContent =
      "You are the Dealer. Shuffle up to 2 times, then click Done.";
    document.getElementById("dealer-controls").classList.remove("hidden");
  } else if (amIPlayerC) {
    document.getElementById("shuffle-subtitle").textContent =
      "You are the Cutter (partner of " + zorWinner.name + "). Wait for " + state.dealerName + " to finish…";
    document.getElementById("shuffle-waiting").classList.remove("hidden");
    document.getElementById("shuffle-wait-text").textContent =
      "Waiting for " + state.dealerName + " to finish shuffling…";
  } else {
    document.getElementById("shuffle-subtitle").textContent = "Waiting for " + state.dealerName + " to shuffle…";
    document.getElementById("shuffle-waiting").classList.remove("hidden");
    document.getElementById("shuffle-wait-text").textContent =
      "Waiting for " + state.dealerName + " to shuffle…";
  }
}

document.getElementById("btn-shuffle").addEventListener("click", () => {
  if (shufflesLeft <= 0) { showToast("No shuffles left!", "error"); return; }
  shufflesLeft--;
  document.getElementById("shuffles-left").textContent = shufflesLeft;

  const stack = document.querySelector(".big-deck-stack");
  if (stack) {
    stack.classList.add("shuffling");
    setTimeout(() => stack.classList.remove("shuffling"), 450);
  }

  state.roomRef.child("shufflePhase/shufflesLeft").set(shufflesLeft);
  // Enable Done button after first shuffle
  if (!state.hasShuffledOnce) {
    state.hasShuffledOnce = true;
    document.getElementById("btn-done-shuffle").disabled = false;
    document.getElementById("btn-done-shuffle").title = "";
  }
  showToast("Shuffled! " + shufflesLeft + " left.", "success");
  if (shufflesLeft === 0) document.getElementById("btn-shuffle").disabled = true;
});

document.getElementById("btn-done-shuffle").addEventListener("click", () => {
  if (!state.hasShuffledOnce) {
    showToast("You must shuffle at least once before dealing!", "error");
    return;
  }
  const deck = buildDeck();
  state.roomRef.child("shufflePhase/deck").set(deck);
  state.roomRef.child("shufflePhase/status").set("cutting");
  document.getElementById("dealer-controls").classList.add("hidden");
  document.getElementById("shuffle-waiting").classList.remove("hidden");
  const cutterName = getSeatName(state.playerCSeat);
  document.getElementById("shuffle-wait-text").textContent = "Waiting for " + cutterName + " to cut the deck…";
  showToast("Done shuffling! Waiting for " + cutterName + " to cut.", "success");
});

document.getElementById("btn-tap").addEventListener("click", () => {
  state.roomRef.child("shufflePhase/tapped").set(true);
  state.roomRef.child("shufflePhase/status").set("done");
  document.getElementById("cut-controls").classList.add("hidden");
  showToast("You tapped! " + state.dealerName + " will reveal " + state.zorWinnerName + "'s first 5 cards.", "success");
});

document.getElementById("btn-cut").addEventListener("click", () => {
  const val = parseInt(document.getElementById("input-cut-number").value);
  if (!val || val < 1 || val > 51) { showToast("Enter a number between 1 and 51.", "error"); return; }
  state.roomRef.child("shufflePhase/cutNumber").set(val);
  state.roomRef.child("shufflePhase/status").set("done");
  document.getElementById("cut-controls").classList.add("hidden");
  showToast("Cut at " + val + " cards!", "success");
});

function listenToShufflePhase(amIDealer, amIPlayerC, zorWinner) {
  // FIX: remove the broken separate deck listener — one listener only
  state.roomRef.child("shufflePhase").on("value", snap => {
    if (!snap.exists()) return;
    const phase = snap.val();

    if (phase.status === "cutting" && amIPlayerC) {
      document.getElementById("shuffle-waiting").classList.add("hidden");
      document.getElementById("cut-controls").classList.remove("hidden");
      document.getElementById("shuffle-subtitle").textContent =
        "Tap the deck (no cut) or enter how many cards to cut.";
      showToast("Your turn to cut the deck!", "success");
    }

    if (phase.status === "cutting" && !amIPlayerC && !amIDealer) {
      document.getElementById("shuffle-wait-text").textContent = "Waiting for " + getSeatName(state.playerCSeat) + " to cut…";
    }

    if (phase.status === "done" && phase.deck) {
      // FIX: stop listening immediately so this block doesn't run twice
      state.roomRef.child("shufflePhase").off();

      if (phase.tapped) {
        handleTap(phase.deck, zorWinner);
      } else if (phase.cutNumber) {
        const cut     = phase.cutNumber;
        const newDeck = [...phase.deck.slice(cut), ...phase.deck.slice(0, cut)];
        // Only one player (dealer) should write the new deck
        if (amIDealer) state.roomRef.child("finalDeck").set(newDeck);
        showToast("Deck cut at " + cut + " cards!", "success");
        setTimeout(() => proceedToDealing(newDeck), 1500);
      }
    }
  });
}

function handleTap(deck, zorWinner) {
  const first5 = deck.slice(0, 5);
  document.getElementById("shuffle-waiting").classList.add("hidden");
  document.getElementById("cut-controls").classList.add("hidden");
  document.getElementById("tap-reveal-panel").classList.remove("hidden");
  document.getElementById("shuffle-subtitle").textContent =
    "⚠ TAP! " + zorWinner.name + "'s first 5 cards are revealed!";

  const container = document.getElementById("tap-reveal-cards");
  container.innerHTML = "";
  first5.forEach(card => {
    const div = document.createElement("div");
    div.className = "zor-picked-item";
    div.innerHTML = `
      <div class="big-card ${card.isRed ? 'red' : ''}">
        <span>${card.rank}</span><span>${card.suit}</span>
      </div>
    `;
    container.appendChild(div);
  });

  setTimeout(() => { document.getElementById("tap-timer-fill").style.width = "0%"; }, 100);
  showToast("Cards revealed for 5 seconds!", "");

  setTimeout(() => {
    document.getElementById("tap-reveal-panel").classList.add("hidden");
    showToast("Proceeding to dealing…", "success");
    setTimeout(() => proceedToDealing(deck), 1000);
  }, 5000);
}

function proceedToDealing(deck) {
  // Only dealer writes to Firebase to avoid 4x writes
  if (state.mySeat === state.dealerSeat) {
    state.roomRef.child("finalDeck").set(deck);
    state.roomRef.child("phase").set("dealing");
  }
  document.getElementById("shuffle-overlay").classList.add("hidden");
  showToast("Shuffling done! Dealing cards now…", "success");
  startDealingPhase(deck);
}

/* ═══════════════════════════════════════════════
/* ═══════════════════════════════════════════════
   BLOCK 4 — DEALING + RANG SELECTION
   
   ARCHITECTURE: Firebase-driven. One player (dealer) writes
   all hands + dealPhase to Firebase. Every screen reacts to
   Firebase changes independently. No one waits on another
   player's animation timers.

   DEAL ORDER per packet: Z → DP → ZP → D
   PACKETS: 5 → 4 → 4
   
   ROLES:
     Z  = Zor winner (rang chooser)
     D  = Dealer (picked by Z from opposite team)
     DP = Dealer's partner
     ZP = Z's partner

   FIREBASE NODES USED:
     /hands/{seat}     — 13-card hand for each seat (dealer writes once)
     /dealPhase        — current step driving all 4 screens
     /rangSuit         — {suit, isRed, chosenBy} written by Z when rang picked
     /revealPopup      — {title, cards, ts} written by Z for group reveals
═══════════════════════════════════════════════ */

const PARTNER = { top:"bottom", bottom:"top", left:"right", right:"left" };

/* ─────────────────────────────────────────────
   ENTRY POINT — called from proceedToDealing()
   deck = 52-card array after shuffle/cut
───────────────────────────────────────────────*/
function startDealingPhase(deck) {
  if (state.dealingStarted) return;
  state.dealingStarted = true;

  // Resolve the 4 roles
  const Z  = state.zorWinnerSeat;
  const D  = state.dealerSeat;
  const DP = PARTNER[D];
  const ZP = PARTNER[Z];
  state.Z  = Z;
  state.D  = D;
  state.DP = DP;
  state.ZP = ZP;

  // Build all 4 hands from the deck
  // Deal order per packet: Z, DP, ZP, D
  const order = [Z, DP, ZP, D];
  const hands  = { [Z]:[], [DP]:[], [ZP]:[], [D]:[] };
  let idx = 0;
  for (const s of order) for (let i = 0; i < 5; i++) hands[s].push(deck[idx++]); // packet 1
  for (const s of order) for (let i = 0; i < 4; i++) hands[s].push(deck[idx++]); // packet 2
  for (const s of order) for (let i = 0; i < 4; i++) hands[s].push(deck[idx++]); // packet 3

  state.allHands   = hands;
  state.myHand     = hands[state.mySeat] || [];
  state.rangChosen = false;
  state.currentRang = null;

  // Clear all hand display areas
  document.getElementById("shuffle-overlay").classList.add("hidden");
  ["top","bottom","left","right"].forEach(s => {
    const el = document.getElementById("hand-" + s);
    if (el) el.innerHTML = "";
  });

  // DEALER writes all hands to Firebase immediately
  if (state.mySeat === D) {
    state.roomRef.child("hands").set(hands).then(() => {
      // After hands written, signal Z to start
      state.roomRef.child("dealPhase").set({ step: "z_pick_timing" });
    });
  }

  // ALL players read their own hand from Firebase as source of truth
  // This ensures card data is identical across all screens
  state.roomRef.child("hands/" + state.mySeat).on("value", snap => {
    if (!snap.exists()) return;
    state.myHand = snap.val();
    state.roomRef.child("hands/" + state.mySeat).off(); // read once then stop
  });

  // Refresh score bar with real player names now that seats are filled
  refreshScoreBarLabels();
  // Every player listens to dealPhase to know what to do next
  listenToDealPhase();
  listenToScore();
}

/* ─────────────────────────────────────────────
   MASTER LISTENER — all 4 screens listen here
   Firebase dealPhase.step drives everything
───────────────────────────────────────────────*/
function listenToDealPhase() {
  state.roomRef.child("dealPhase").on("value", snap => {
    if (!snap.exists()) return;
    const phase = snap.val();
    handleDealPhaseStep(phase);
  });
}

function handleDealPhaseStep(phase) {
  const step    = phase.step;
  const timing  = phase.timing || null;
  const amIZ    = state.mySeat === state.Z;
  const amIDealer = state.mySeat === state.D;

  // ── Step: Z sees his first 5 and picks timing ──────────────────────────
  if (step === "z_pick_timing") {
    if (amIZ && !state._first5Shown) {
      state._first5Shown = true;
      document.getElementById("hand-bottom").innerHTML = "";
      // Read from Firebase to guarantee correct card data
      state.roomRef.child("hands/" + state.mySeat).once("value").then(snap => {
        if (!snap.exists()) return;
        const hand = snap.val();
        state.myHand = hand; // sync state.myHand from Firebase
        showMyCards(hand.slice(0, 5));
        showRangTimingChoice();
      });
    } else if (!amIZ) {
      setDealStatus("⏳ Waiting for " + state.zorWinnerName + " to choose rang timing…");
    }
    return;
  }

  // ── Step: timing chosen — each option has its own flow ─────────────────
  if (step === "timing_now") {
    if (amIZ && !state.rangChosen && !state._suitPickerShown) {
      state._suitPickerShown = true;
      // Hide timing menu first, then show suit picker only
      document.getElementById("rang-options").classList.add("hidden");
      document.getElementById("rang-suit-picker").classList.add("hidden");
      document.getElementById("rang-overlay").classList.add("hidden");
      setTimeout(() => showSuitPicker(), 50); // tiny delay so hidden state settles
    } else if (!amIZ) {
      setDealStatus("⏳ Waiting for " + state.zorWinnerName + " to pick rang suit…");
    }
    return;
  }

  if (step === "timing_partner") {
    // Show all players the reveal popup, then Z picks suit
    if (!state._revealHandled_partner) {
      state._revealHandled_partner = true;
      // Read ZP's cards from Firebase (works on ALL 4 screens, not just dealer)
      state.roomRef.child("hands/" + state.ZP).once("value").then(snap => {
        const zp5 = snap.exists() ? snap.val().slice(0, 5) : [];
        doRevealPopup("👀 " + getSeatName(state.ZP) + "'s first 5 cards (partner of " + state.zorWinnerName + "):", zp5, () => {
          // AUTO pick rang from partner's 5 cards — only Z writes to Firebase
          if (amIZ && !state.rangChosen) {
            const autoResult = autoPickRang(zp5);
            if (autoResult && autoResult.suit === null) {
              // Fully tied — show only tied suits, cards stay visible
              showTiedSuitPicker(autoResult.tiedSuits, "partner");
            } else {
              state.rangChosen = true;
              const autoSuit = autoResult ? autoResult.suit : "♠";
              const isRed    = autoResult ? autoResult.isRed : false;
              showToast("Rang auto-set to " + autoSuit + " from " + getSeatName(state.ZP) + "'s cards!", "success");
              state.roomRef.child("dealPhase").once("value").then(s => {
                const currentTiming = s.exists() ? (s.val().timing || "partner") : "partner";
                state.roomRef.child("dealPhase").update({
                  step: "rang_chosen", timing: currentTiming,
                  rang: { suit: autoSuit, isRed, chosenBy: state.zorWinnerName + " (auto)" }
                });
              });
            }
          }
        });
      });
    }
    return;
  }

  if (step === "timing_own") {
    // Show all players Z's last 4 cards, then Z picks suit
    if (!state._revealHandled_own) {
      state._revealHandled_own = true;
      // Read Z's cards from Firebase (works on ALL 4 screens)
      state.roomRef.child("hands/" + state.Z).once("value").then(snap => {
        const last4 = snap.exists() ? snap.val().slice(9, 13) : [];
        doRevealPopup("👀 " + state.zorWinnerName + "'s last 4 cards:", last4, () => {
          // AUTO pick rang from Z's last 4 cards — only Z writes to Firebase
          if (amIZ && !state.rangChosen) {
            const autoResult = autoPickRang(last4);
            if (autoResult && autoResult.suit === null) {
              // Fully tied — show only tied suits, cards stay visible
              showTiedSuitPicker(autoResult.tiedSuits, "own");
            } else {
              state.rangChosen = true;
              const autoSuit = autoResult ? autoResult.suit : "♠";
              const isRed    = autoResult ? autoResult.isRed : false;
              showToast("Rang auto-set to " + autoSuit + " from last 4 cards!", "success");
              state.roomRef.child("dealPhase").once("value").then(s => {
                const currentTiming = s.exists() ? (s.val().timing || "own") : "own";
                state.roomRef.child("dealPhase").update({
                  step: "rang_chosen", timing: currentTiming,
                  rang: { suit: autoSuit, isRed, chosenBy: state.zorWinnerName + " (auto)" }
                });
              });
            }
          }
        });
      });
    }
    return;
  }

  // ── Step: rang chosen — show banner, then each player shows their own hand ─
  if (step === "rang_chosen") {
    // Show rang banner (only once)
    if (!state.currentRang) {
      onRangSelected(phase.rang);
    }
    // Each player now displays their own full hand from Firebase
    // (already written at dealing start)
    if (!state._handDisplayed) {
      state._handDisplayed = true;
      displayMyHandFromFirebase(phase.timing);
    }
    return;
  }

  // ── Step: reject — go back to shuffle ──────────────────────────────────
  if (step === "reject") {
    resetForReshuffle();
    return;
  }
}

/* ─────────────────────────────────────────────
   DISPLAY MY HAND
   Each player reads their own hand from Firebase
   and shows it. Correct per-timing sequence below.
───────────────────────────────────────────────*/
function displayMyHandFromFirebase(timing) {
  const mySeat = state.mySeat;
  state.roomRef.child("hands/" + mySeat).once("value").then(snap => {
    if (!snap.exists()) return;
    const hand = snap.val();

    // Show correct cards based on timing
    // For Z: first 5 already shown. Show remaining based on timing.
    // For non-Z: show all 13 in correct packet order.

    if (mySeat === state.Z) {
      showZRemainingCards(hand, timing);
    } else {
      showFullHandInPackets(hand);
    }
  });
}

/* ─────────────────────────────────────────────
   Z's remaining cards after rang chosen
───────────────────────────────────────────────*/
function showZRemainingCards(hand, timing) {
  if (timing === "now") {
    // Z had first 5. Now gets packets 2 and 3.
    showMyCards(hand.slice(5, 9));
    showMyCards(hand.slice(9, 13));
  } else if (timing === "partner") {
    // Z had first 5. Gets packets 2 and 3 after rang.
    showMyCards(hand.slice(5, 9));
    showMyCards(hand.slice(9, 13));
  } else if (timing === "own") {
    // Z had first 5 + second packet (5+4=9). Gets last 4 now.
    showMyCards(hand.slice(5, 9));
    showMyCards(hand.slice(9, 13));
  }
  finishDealing();
}

/* ─────────────────────────────────────────────
   Non-Z players: show all 13 cards in sequence
   Packet 1 (5) → Packet 2 (4) → Packet 3 (4)
───────────────────────────────────────────────*/
function showFullHandInPackets(hand) {
  hideDealStatus();
  // Clear any leftover cards first (e.g. from reveal glitch)
  document.getElementById("hand-bottom").innerHTML = "";
  showMyCards(hand.slice(0, 5));
  showMyCards(hand.slice(5, 9));
  showMyCards(hand.slice(9, 13));
  finishDealing();
}

/* ─────────────────────────────────────────────
   Show an array of cards to the local player
   (adds them to hand-bottom immediately — no timer)
───────────────────────────────────────────────*/
function showMyCards(cards) {
  cards.forEach(card => addCardToMyHand(card));
}

function addCardToMyHand(card) {
  const container = document.getElementById("hand-bottom");
  const el = document.createElement("div");
  el.className = "hand-card " + (card.isRed ? "red" : "black");
  el.innerHTML = `<span class="hc-rank">${card.rank}</span><span class="hc-suit">${card.suit}</span>`;
  container.appendChild(el);
}

/* ─────────────────────────────────────────────
   Show backs on opponent seats
   (called once, right after rang chosen, so everyone
    can see how many cards each opponent has)
───────────────────────────────────────────────*/
function showOpponentBacks() {
  ["top","left","right"].forEach(seat => {
    if (seat === state.mySeat) return;
    const el = document.getElementById("hand-" + seat);
    if (!el) return;
    el.innerHTML = "";
    for (let i = 0; i < 13; i++) {
      const c = document.createElement("div");
      c.className = "card-back-mini";
      el.appendChild(c);
    }
  });
}

function finishDealing() {
  hideDealStatus();
  showOpponentBacks();
  document.getElementById("btn-hide-cards").style.display = "inline-block";

  // Enable/disable redeal button in settings based on dealer status
  const dealerSeatNow = state.D || state.dealerSeat;
  const redealbtn = document.getElementById("btn-request-redeal");
  const redealHint = document.getElementById("redeal-hint");
  if (state.mySeat === dealerSeatNow) {
    if (redealbtn) { redealbtn.disabled = false; redealbtn.textContent = "🔄 Request Redeal"; }
    if (redealHint) redealHint.textContent = "Ask all 3 players to approve a redeal. Available before first trick.";
  } else {
    if (redealbtn) { redealbtn.disabled = true; redealbtn.textContent = "🔄 Request Redeal (Dealer only)"; }
  }

  // Start gameplay after short pause so players can see their cards
  setTimeout(() => startGameplay(), 1500);
}


/* ─────────────────────────────────────────────
   AUTO RANG CALCULATOR
   Used for timing_partner and timing_own.
   Rule:
   1. Find the single highest rank across all cards
   2. If only one suit has that rank → that suit is rang
   3. If multiple suits tie on highest rank →
      count cards per tied suit → most cards wins
   4. Still tied → compare 2nd highest card of each tied suit
───────────────────────────────────────────────*/
function autoPickRang(cards) {
  if (!cards || cards.length === 0) return null;

  // Group cards by suit
  const bySuit = {};
  cards.forEach(c => {
    if (!bySuit[c.suit]) bySuit[c.suit] = [];
    bySuit[c.suit].push(RANK_VALUE[c.rank]);
  });

  // Sort each suit's values descending
  Object.keys(bySuit).forEach(s => bySuit[s].sort((a, b) => b - a));

  // Find global highest rank value
  const globalMax = Math.max(...cards.map(c => RANK_VALUE[c.rank]));

  // Find suits that have that highest rank
  const tiedSuits = Object.keys(bySuit).filter(s => bySuit[s][0] === globalMax);

  if (tiedSuits.length === 1) {
    // Clear winner on highest card
    const suit = tiedSuits[0];
    return { suit, isRed: suit === "♥" || suit === "♦" };
  }

  // Tie on highest card — compare count
  const maxCount = Math.max(...tiedSuits.map(s => bySuit[s].length));
  const countWinners = tiedSuits.filter(s => bySuit[s].length === maxCount);

  if (countWinners.length === 1) {
    const suit = countWinners[0];
    return { suit, isRed: suit === "♥" || suit === "♦" };
  }

  // Still tied — compare 2nd highest card (index 1, -1 if only 1 card)
  let bestSuit = null;
  let bestSecond = -2;
  let finalTied = [];

  for (let i = 0; i < countWinners.length; i++) {
    const s = countWinners[i];
    const second = bySuit[s][1] ?? -1;
    if (second > bestSecond) {
      bestSecond = second;
      bestSuit = s;
      finalTied = [s];
    } else if (second === bestSecond) {
      finalTied.push(s);
    }
  }

  // One winner after 2nd highest comparison
  if (finalTied.length === 1) {
    return { suit: bestSuit, isRed: bestSuit === "♥" || bestSuit === "♦" };
  }

  // Fully tied — Z must pick manually
  return { suit: null, tiedSuits: finalTied };
}

/* ─────────────────────────────────────────────
   RANG TIMING CHOICE (shown to Z only)
───────────────────────────────────────────────*/
function showRangTimingChoice() {
  const hand5     = state.myHand.slice(0, 5);
  const canReject = hand5.every(c => !["J","Q","K","A"].includes(c.rank));

  // Render Z's first 5 cards
  const f5 = document.getElementById("rang-first5");
  f5.innerHTML = "";
  hand5.forEach(card => {
    const d = document.createElement("div");
    d.className = "rang-card " + (card.isRed ? "red" : "black");
    d.innerHTML = `<span>${card.rank}</span><span>${card.suit}</span>`;
    f5.appendChild(d);
  });

  // Show/hide reject button — only if ALL 5 are below J
  document.getElementById("rang-reject-btn").style.display = canReject ? "block" : "none";
  document.getElementById("rang-subtitle").textContent = canReject
    ? "All 5 below J — you may reject or choose timing:"
    : "Your first 5 cards. Choose when to pick Rang:";

  // Show ONLY the timing menu — hide suit picker, show cards and subtitle
  document.getElementById("rang-options").classList.remove("hidden");
  document.getElementById("rang-first5").classList.remove("hidden");
  document.getElementById("rang-subtitle").classList.remove("hidden");
  document.getElementById("rang-suit-picker").classList.add("hidden");
  document.getElementById("rang-overlay").classList.remove("hidden");
}

// Z clicks "Choose NOW" — hide timing menu, Firebase triggers suit picker
document.getElementById("rang-now-btn").addEventListener("click", () => {
  if (state.mySeat !== state.Z) return;
  document.getElementById("rang-overlay").classList.add("hidden");
  document.getElementById("rang-options").classList.add("hidden");
  document.getElementById("rang-suit-picker").classList.add("hidden");
  state.roomRef.child("dealPhase").update({ step: "timing_now", timing: "now" });
});

// Z clicks "Partner's 5 first"
document.getElementById("rang-partner-btn").addEventListener("click", () => {
  if (state.mySeat !== state.Z) return;
  document.getElementById("rang-overlay").classList.add("hidden");
  state.roomRef.child("dealPhase").update({ step: "timing_partner", timing: "partner" });
});

// Z clicks "My last 4 first"
document.getElementById("rang-own-btn").addEventListener("click", () => {
  if (state.mySeat !== state.Z) return;
  document.getElementById("rang-overlay").classList.add("hidden");
  state.roomRef.child("dealPhase").update({ step: "timing_own", timing: "own" });
});

// Z clicks "Reject hand"
document.getElementById("rang-reject-btn").addEventListener("click", () => {
  if (state.mySeat !== state.Z) return;
  document.getElementById("rang-overlay").classList.add("hidden");
  showToast("Hand rejected! Restarting shuffle…", "");
  state.roomRef.child("dealPhase").update({ step: "reject" });
});


/* ─────────────────────────────────────────────
   TIED SUIT PICKER — shown to Z when auto rang
   cannot decide. Shows only the tied suits.
   Revealed cards stay visible above the buttons.
───────────────────────────────────────────────*/
function showTiedSuitPicker(tiedSuits, timing) {
  // Rebuild suit buttons showing only the tied suits
  const row = document.querySelector(".rang-suit-row");
  row.innerHTML = "";
  tiedSuits.forEach(suit => {
    const isRed = suit === "♥" || suit === "♦";
    const btn = document.createElement("button");
    btn.className = "rang-suit-btn " + (isRed ? "red" : "black");
    btn.dataset.suit = suit;
    const labels = { "♥":"Hearts", "♦":"Diamonds", "♠":"Spades", "♣":"Clubs" };
    btn.innerHTML = suit + "<span>" + labels[suit] + "</span>";
    btn.addEventListener("click", () => {
      if (state.rangChosen) return;
      state.rangChosen = true;
      document.getElementById("rang-overlay").classList.add("hidden");
      showToast("Rang set to " + suit + "! (tie broken manually)", "success");
      state.roomRef.child("dealPhase").update({
        step: "rang_chosen", timing,
        rang: { suit, isRed, chosenBy: state.zorWinnerName + " (tie)" }
      });
    });
    row.appendChild(btn);
  });

  // Hide timing buttons, keep revealed cards visible, show suit picker
  document.getElementById("rang-options").classList.add("hidden");
  document.getElementById("rang-subtitle").classList.add("hidden");
  document.getElementById("rang-pick-subtitle").textContent = "🤝 Tie! Pick the Rang from these suits:";
  document.getElementById("rang-suit-picker").classList.remove("hidden");
  document.getElementById("rang-overlay").classList.remove("hidden");
}

/* ─────────────────────────────────────────────
   SUIT PICKER (Z only — shown after timing chosen)
───────────────────────────────────────────────*/
function showSuitPicker() {
  // Hide timing buttons only — keep first 5 cards visible
  document.getElementById("rang-options").classList.add("hidden");
  document.getElementById("rang-subtitle").classList.add("hidden");
  document.getElementById("rang-suit-picker").classList.remove("hidden");
  document.getElementById("rang-overlay").classList.remove("hidden");
  document.getElementById("rang-pick-subtitle").textContent = "Pick the Rang (trump suit):";
}

document.querySelectorAll(".rang-suit-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    if (state.mySeat !== state.Z) return;
    if (state.rangChosen) return;
    state.rangChosen = true;

    const suit  = btn.dataset.suit;
    const isRed = suit === "♥" || suit === "♦";
    document.getElementById("rang-overlay").classList.add("hidden");
    showToast("Rang set to " + suit + "!", "success");

    // Get the current timing from Firebase, then write rang_chosen
    state.roomRef.child("dealPhase").once("value").then(snap => {
      const currentTiming = snap.exists() ? (snap.val().timing || "now") : "now";
      state.roomRef.child("dealPhase").update({
        step:   "rang_chosen",
        timing: currentTiming,
        rang:   { suit, isRed, chosenBy: state.playerName }
      });
    });
  });
});

/* ─────────────────────────────────────────────
   RANG SELECTED — show banner to everyone
───────────────────────────────────────────────*/
function onRangSelected(rang) {
  if (state.currentRang) return;
  state.currentRang = rang.suit;

  const banner = document.getElementById("rang-banner");
  banner.textContent = "Rang: " + rang.suit + "  (chosen by " + rang.chosenBy + ")";
  banner.className   = "rang-banner " + (rang.isRed ? "red" : "black");
  banner.classList.remove("hidden");
  updatePhaseDisplay("playing");
  showToast("Rang is " + rang.suit + "! Game on!", "success");
}

/* ─────────────────────────────────────────────
   REVEAL POPUP — shown to all 4 players
   doRevealPopup runs locally on every screen.
   For partner/own: Z's screen calls doRevealPopup
   directly (it fires from handleDealPhaseStep which
   runs on all 4 screens when Firebase step changes).
───────────────────────────────────────────────*/
function doRevealPopup(title, cards, onDone) {
  const panel = document.getElementById("reveal-popup");
  const tEl   = document.getElementById("reveal-popup-title");
  const area  = document.getElementById("reveal-popup-cards");
  const fill  = document.getElementById("reveal-popup-timer");

  tEl.textContent = title;
  area.innerHTML  = "";
  cards.forEach(card => {
    const d = document.createElement("div");
    d.className = "reveal-card " + (card.isRed ? "red" : "black");
    d.innerHTML = `<span>${card.rank}</span><span>${card.suit}</span>`;
    area.appendChild(d);
  });

  panel.classList.remove("hidden");
  fill.style.transition = "none";
  fill.style.width      = "100%";
  setTimeout(() => {
    fill.style.transition = "width 15s linear";
    fill.style.width      = "0%";
  }, 80);

  setTimeout(() => {
    panel.classList.add("hidden");
    if (onDone) onDone();
  }, 15000);
}

/* ─────────────────────────────────────────────
   STATUS BAR helpers
───────────────────────────────────────────────*/
function setDealStatus(msg) {
  const el = document.getElementById("deal-status");
  if (el) { el.textContent = msg; el.classList.remove("hidden"); }
}
function hideDealStatus() {
  const el = document.getElementById("deal-status");
  if (el) el.classList.add("hidden");
}

/* ─────────────────────────────────────────────
   RESET FOR RESHUFFLE (reject hand)
───────────────────────────────────────────────*/
function resetForReshuffle() {
  // Stop listening to dealPhase so it doesn't loop
  state.roomRef.child("dealPhase").off();

  ["hands","finalDeck","shufflePhase","dealPhase","rangSuit","revealPopup"].forEach(k =>
    state.roomRef.child(k).remove()
  );

  state.dealingStarted       = false;
  state.shuffleStarted       = false;
  state.dealerPickHandled    = false;
  state.rangChosen           = false;
  state.currentRang          = null;
  state.allHands             = null;
  state.myHand               = [];
  state._revealHandled_partner = false;
  state._revealHandled_own     = false;
  state._handDisplayed         = false;
  state._first5Shown           = false;
  state._suitPickerShown       = false;

  document.getElementById("hand-bottom").innerHTML = "";
  ["top","left","right"].forEach(s => {
    const el = document.getElementById("hand-" + s);
    if (el) el.innerHTML = "";
  });
  document.getElementById("rang-banner").classList.add("hidden");
  document.getElementById("reveal-popup").classList.add("hidden");
  hideDealStatus();

  // Dealer is automatic — just restart shuffle directly
  startShufflePhase();
}

/* ─────────────────────────────────────────────
   HIDE MY CARDS TOGGLE
───────────────────────────────────────────────*/
document.getElementById("btn-hide-cards").addEventListener("click", () => {
  state.cardsHidden = !state.cardsHidden;
  document.getElementById("btn-hide-cards").textContent =
    state.cardsHidden ? "👁 Show My Cards" : "🙈 Hide My Cards";
  document.querySelectorAll("#hand-bottom .hand-card").forEach(el => {
    el.classList.toggle("card-hidden", state.cardsHidden);
  });
});
/* ═══════════════════════════════════════════════
   REDEAL REQUEST
   Dealer can request a redeal before first trick.
   All 3 other players must approve via popup overlay.
   Any rejection cancels it. All 3 approve → back to shuffle.
═══════════════════════════════════════════════ */

document.getElementById("btn-request-redeal").addEventListener("click", () => {
  if (state.mySeat !== (state.D || state.dealerSeat)) return;
  if (state.redealRequested) { showToast("Redeal already requested!", "error"); return; }
  state.redealRequested = true;
  document.getElementById("btn-request-redeal").disabled = true;
  document.getElementById("btn-request-redeal").textContent = "⏳ Waiting for approval…";

  // Write redeal request to Firebase — ts prevents stale triggers
  state.roomRef.child("redealRequest").set({
    requestedBy: state.playerName,
    requestedBySeat: state.mySeat,
    votes: {},
    ts: Date.now()
  });
  showToast("Redeal requested! Waiting for all 3 players to approve…", "");
  // listenToRedealVotes() already running for all 4 players from startGameplay
});

function listenToRedealVotes() {
  state.roomRef.child("redealRequest").off(); // prevent stacking
  // Record the time we start listening — ignore any requests older than this
  const listenStartTs = Date.now();
  state.roomRef.child("redealRequest").on("value", snap => {
    if (!snap.exists()) return;
    const req = snap.val();

    // Ignore stale requests from previous rounds
    if (req.ts && req.ts < listenStartTs - 2000) return;

    // Show popup to the other 3 players (not the dealer who requested)
    if (state.mySeat !== req.requestedBySeat && !state._redealPopupShown) {
      state._redealPopupShown = true;
      showRedealPopup(req.requestedBy);
    }

    // Count votes
    const votes = req.votes || {};
    const voteList = Object.values(votes);
    const approved = voteList.filter(v => v === "approve").length;
    const rejected = voteList.filter(v => v === "reject").length;

    // Update dealer's waiting button
    if (state.mySeat === req.requestedBySeat) {
      const nonDealerSeats = ["top","bottom","left","right"].filter(s => s !== state.mySeat);
      const needed = nonDealerSeats.length; // 3
      document.getElementById("btn-request-redeal").textContent =
        "⏳ Approvals: " + approved + "/" + needed;
    }

    // Someone rejected — cancel immediately
    if (rejected > 0) {
      state.roomRef.child("redealRequest").off();
      state.roomRef.child("redealRequest").remove();
      state._redealPopupShown = false;
      hideRedealPopup();
      if (state.mySeat === req.requestedBySeat) {
        document.getElementById("btn-request-redeal").disabled = false;
        document.getElementById("btn-request-redeal").textContent = "🔄 Request Redeal";
        state.redealRequested = false;
      }
      const rejecterSeat = Object.keys(votes).find(s => votes[s] === "reject");
      const rejecterName = rejecterSeat ? getSeatName(rejecterSeat) : "Someone";
      showToast(rejecterName + " rejected the redeal.", "error");
      // Re-attach listener so dealer can request again and all players see new popup
      setTimeout(() => listenToRedealVotes(), 300);
      return;
    }

    // All 3 approved — dealer writes redealApproved node, ALL 4 screens react
    const nonDealerSeats = ["top","bottom","left","right"].filter(s => s !== req.requestedBySeat);
    if (approved === nonDealerSeats.length) {
      state.roomRef.child("redealRequest").off();
      state._redealPopupShown = false;
      hideRedealPopup();
      showToast("All approved! Redealing…", "success");
      // Only dealer writes the trigger — all 4 screens react via listenForRedealApproved
      if (state.mySeat === req.requestedBySeat) {
        state.roomRef.child("redealApproved").set({ ts: Date.now() });
      }
    }
  });
}

function showRedealPopup(dealerName) {
  const ov = document.getElementById("redeal-popup");
  document.getElementById("redeal-popup-dealer").textContent = dealerName;
  ov.classList.remove("hidden");

  // Clone buttons to avoid stacking listeners
  ["redeal-approve", "redeal-reject"].forEach(id => {
    const old = document.getElementById(id);
    const fresh = old.cloneNode(true);
    old.parentNode.replaceChild(fresh, old);
  });

  document.getElementById("redeal-approve").addEventListener("click", () => {
    hideRedealPopup();
    state.roomRef.child("redealRequest/votes/" + state.mySeat).set("approve");
    showToast("You approved the redeal.", "success");
  });
  document.getElementById("redeal-reject").addEventListener("click", () => {
    hideRedealPopup();
    state.roomRef.child("redealRequest/votes/" + state.mySeat).set("reject");
    showToast("You rejected the redeal.", "error");
  });
}

function hideRedealPopup() {
  document.getElementById("redeal-popup").classList.add("hidden");
}


function listenForRedealApproved() {
  state.roomRef.child("redealApproved").off();
  state.roomRef.child("redealApproved").on("value", snap => {
    if (!snap.exists()) return;
    state.roomRef.child("redealApproved").off();
    // ALL 4 players run the full reset
    resetForRedeal();
  });
}

function resetForRedeal() {
  // Detach ALL active listeners to prevent duplicates on redeal
  state.roomRef.child("redealApproved").off();
  state.roomRef.child("trick").off();
  state.roomRef.child("trickResult").off();
  state.roomRef.child("roundOver").off();
  state.roomRef.child("newRound").off();
  state.roomRef.child("dealPhase").off();
  state.roomRef.child("redealRequest").off();
  state.roomRef.child("shufflePhase").off();

  // Clean up all dealing-related Firebase nodes
  ["trick","trickResult","hands","dealPhase","finalDeck",
   "shufflePhase","rangSuit","revealPopup","redealRequest","redealApproved"].forEach(k =>
    state.roomRef.child(k).remove()
  );

  // Reset ALL state flags cleanly
  state.dealingStarted         = false;
  state.shuffleStarted         = false;
  state.rangChosen             = false;
  state.currentRang            = null;
  state.allHands               = null;
  state.myHand                 = [];
  state._revealHandled_partner = false;
  state._revealHandled_own     = false;
  state._handDisplayed         = false;
  state._first5Shown           = false;
  state._suitPickerShown       = false;
  state.redealRequested        = false;
  state._redealPopupShown      = false;
  state.trickNum               = 0;
  state.tricksTB               = 0;
  state.tricksLR               = 0;
  state.trickPlays             = {};
  state.ledSuit                = null;
  state.trickResultHandled     = false;
  state.roundOverHandled       = false;
  state._roundOverShown        = false;
  state._newRoundHandled       = false;
  state._lastHandledTrick      = -1;

  // Clear card displays
  document.getElementById("hand-bottom").innerHTML = "";
  ["top","left","right"].forEach(s => {
    const el = document.getElementById("hand-" + s);
    if (el) el.innerHTML = "";
  });
  ["top","bottom","left","right"].forEach(s => {
    const z = document.getElementById("play-" + s);
    if (z) z.innerHTML = "";
  });
  document.getElementById("rang-banner").classList.add("hidden");
  document.getElementById("reveal-popup").classList.add("hidden");
  document.getElementById("rang-overlay").classList.add("hidden");
  const _rdBtnReset = document.getElementById("btn-request-redeal");
  if (_rdBtnReset) { _rdBtnReset.disabled = true; _rdBtnReset.textContent = "🔄 Request Redeal"; }
  document.getElementById("btn-hide-cards").style.display = "none";
  // Reset shuffle UI controls to clean state
  document.getElementById("dealer-controls").classList.add("hidden");
  document.getElementById("cut-controls").classList.add("hidden");
  document.getElementById("shuffle-waiting").classList.add("hidden");
  document.getElementById("tap-reveal-panel").classList.add("hidden");
  hideDealStatus();

  // Go back to shuffle phase — same Z and Dealer, just reshuffle
  startShufflePhase();
}

/* ═══════════════════════════════════════════════
   SYNC MY SCREEN — in settings panel
   No timer, no guards. Anyone can click anytime.
   - If player already played this trick → re-submit same card to Firebase
   - If player hasn't played yet → re-enable cards so they can play
═══════════════════════════════════════════════ */


/* ─────────────────────────────────────────────
   SETTINGS PANEL — open/close
───────────────────────────────────────────────*/
document.getElementById("btn-settings").addEventListener("click", () => {
  document.getElementById("settings-panel").classList.toggle("hidden");
});
document.getElementById("btn-settings-close").addEventListener("click", () => {
  document.getElementById("settings-panel").classList.add("hidden");
});
document.addEventListener("click", (e) => {
  const panel = document.getElementById("settings-panel");
  if (!panel || panel.classList.contains("hidden")) return;
  if (!panel.contains(e.target) && e.target.id !== "btn-settings") {
    panel.classList.add("hidden");
  }
});

/* ─────────────────────────────────────────────
   SYNC MY SCREEN button logic
───────────────────────────────────────────────*/
document.getElementById("btn-sync-screen").addEventListener("click", () => {
  document.getElementById("settings-panel").classList.add("hidden");

  if (!state.roomRef) { showToast("Not in a game yet.", "error"); return; }

  state.roomRef.child("trick").once("value").then(snap => {
    if (!snap.exists()) {
      // No active trick — just re-enable cards if it's my turn
      if (state.currentTurn === state.mySeat) {
        enableMyCards();
        highlightPlayableCards();
        showToast("Screen synced! Play your card.", "success");
      } else {
        showToast("Screen synced!", "success");
      }
      return;
    }

    const trick = snap.val();
    const plays = trick.plays || {};

    if (plays[state.mySeat]) {
      // I already played a card — re-submit same card to unstick the trick
      const myCard = plays[state.mySeat];
      const nextTurn = trick.turn; // keep current turn as-is
      // Re-write my play to Firebase to force all screens to re-sync
      state.roomRef.child("trick/plays/" + state.mySeat).set(myCard);
      showToast("Screen synced! Your card re-submitted.", "success");
    } else {
      // I haven't played yet — sync local state then refresh Firebase turn
      state.currentTurn = state.mySeat;
      state.ledSuit     = trick.ledSuit || null;
      state.trickPlays  = plays;
      state.roomRef.child("trick/turn").set(state.mySeat);
      enableMyCards();
      highlightPlayableCards();
      showToast("Screen synced! Play your card.", "success");
    }
  });
});

/* ═══════════════════════════════════════════════
   BLOCK 5 — GAMEPLAY

   CLOCKWISE ORDER: bottom → right → top → left → bottom
   FIRST LEAD: Z (rang chooser)
   AFTER EACH TRICK: winner of trick leads next

   TRICK RULES:
   - Led suit must be followed if you have it
   - If no led suit: play anything, but only rang wins
   - Highest card of led suit wins (if no rang played)
   - Highest rang card wins (if rang played)
   - Playing wrong suit when you have led suit = CHEATING → opponent gets 7pts

   SCORING:
   - First team to 7 tricks wins the round
   - Win with opponent having 0 tricks = Kot (3pts) if Z team wins
   - Win with opponent having 0 tricks = Rang Kot (7pts) if Dealer team wins
   - Normal win = 1pt

   NEW ROUND:
   - Z team wins → same Z, Z picks new dealer
   - D team wins → DP becomes new Z, new Z picks dealer
   - New Z's partner always cuts

   FIREBASE NODES:
   /trick         — { plays:{seat:card}, ledSuit, ledBy, turn }
   /trickResult   — { winner, trickNum } written after each trick
   /score         — { tb: N, lr: N }
   /roundOver     — { winner:"tb"|"lr", type:"normal"|"kot"|"rangkot", pts }
   /newRound      — { newZ, newZName } signals next round start
═══════════════════════════════════════════════ */

const CLOCKWISE = {
  bottom: "right", right: "top", top: "left", left: "bottom"
};

// LEFT_OF: person sitting to Rang Chooser's left = always the Dealer
// Clockwise order: bottom→left→top→right→bottom
// So left of bottom=left, left of left=top, left of top=right, left of right=bottom
const LEFT_OF = {
  bottom: "left", left: "top", top: "right", right: "bottom"
};

/* ─────────────────────────────────────────────
   ENTRY POINT — called from finishDealing()
───────────────────────────────────────────────*/
function startGameplay() {
  // NOTE: redeal button stays visible here — hidden only when first card is played
  state.redealRequested   = false;
  state._redealPopupShown = false;

  // Init trick state
  state.trickNum          = 0;       // 0-12
  state.tricksTB          = 0;       // tricks won by top/bottom team
  state.tricksLR          = 0;       // tricks won by left/right team
  state.currentTurn       = state.Z; // Z leads first
  state.trickPlays        = {};      // { seat: card } for current trick
  state.ledSuit           = null;
  state.playedCardIndices = new Set(); // always init here

  updatePhaseDisplay("playing");
  updateTurnIndicator();

  // Only Z writes the first trick node
  if (state.mySeat === state.Z) {
    state.roomRef.child("trick").set({
      plays: {}, ledSuit: null, ledBy: state.Z, turn: state.Z, trickNum: 0
    });
  }

  listenToTrick();
  listenToTrickResult();
  listenToRoundOver();
  listenToNewRound();
  listenToRedealVotes();        // ALL 4 players listen for redeal requests
  listenForRedealApproved();    // ALL 4 players react when redeal is approved

  // Make my cards clickable
  enableMyCards();
}

/* ─────────────────────────────────────────────
   ENABLE / DISABLE card clicks
───────────────────────────────────────────────*/
function enableMyCards() {
  // Only called when it IS my turn — wire up onclick on all cards,
  // but highlightPlayableCards() will grey out/disable invalid ones right after.
  document.querySelectorAll("#hand-bottom .hand-card").forEach((el, i) => {
    el.onclick = () => onCardClick(i);
    el.classList.remove("card-disabled");
  });
}

function disableMyCards() {
  document.querySelectorAll("#hand-bottom .hand-card").forEach(el => {
    el.onclick = null;
    el.classList.remove("playable", "must-follow", "card-disabled", "rang-card");
  });
}

/* ─────────────────────────────────────────────
   CARD CLICK — player plays a card
───────────────────────────────────────────────*/
function onCardClick(cardIndex) {
  const card = state.myHand[cardIndex];
  if (!card) return;

  // Read fresh from Firebase to avoid stale state issues
  state.roomRef.child("trick").once("value").then(snap => {
    if (!snap.exists()) { showToast("No active trick!", "error"); return; }
    const trick = snap.val();
    const plays  = trick.plays || {};

    // Sync local state with Firebase truth
    state.currentTurn = trick.turn;
    state.ledSuit     = trick.ledSuit || null;
    state.trickPlays  = plays;

    if (trick.turn !== state.mySeat) {
      showToast("Not your turn!", "error"); return;
    }
    if (plays[state.mySeat]) {
      showToast("You already played!", "error"); return;
    }

    // ── PLAY THE CARD ────────────────────────────
    // Disable redeal once first card is played
    const _rdBtn = document.getElementById("btn-request-redeal");
    if (_rdBtn && !_rdBtn.disabled) {
      _rdBtn.disabled = true;
      _rdBtn.textContent = "🔄 Redeal (game in progress)";
    }

    // Remove card from hand display
    const handEl = document.getElementById("hand-bottom");
    const cardEls = handEl.querySelectorAll(".hand-card");
    if (cardEls[cardIndex]) cardEls[cardIndex].remove();

    // Remove from local hand array
    state.myHand.splice(cardIndex, 1);
    enableMyCards();

    // Write play + advance turn atomically
    const nextTurn   = CLOCKWISE[state.mySeat];
    const isFirstCard = !trick.ledSuit;

    const update = {};
    update["plays/" + state.mySeat] = card;
    update["turn"] = nextTurn;
    if (isFirstCard) {
      update["ledSuit"] = card.suit;
      update["ledBy"]   = state.mySeat;
      state.ledSuit     = card.suit;
    }

    state.roomRef.child("trick").update(update);
    disableMyCards();
  });
}

/* ─────────────────────────────────────────────
   LISTEN TO TRICK — drives all 4 screens
───────────────────────────────────────────────*/
function listenToTrick() {
  state.roomRef.child("trick").on("value", snap => {
    if (!snap.exists()) return;
    const trick = snap.val();

    state.currentTurn = trick.turn;
    state.ledSuit     = trick.ledSuit || null;
    state.trickPlays  = trick.plays   || {};

    // Show all played cards on table
    renderPlayedCards(trick.plays || {});

    // Update whose turn it is
    updateTurnIndicator();

    // If it's my turn, enable my cards
    if (trick.turn === state.mySeat && !state.trickPlays[state.mySeat]) {
      enableMyCards();
      highlightPlayableCards();
      showToast("Your turn!", "success");
    } else {
      disableMyCards();
    }

    // All 4 played — evaluate trick (only Z or current leader writes result)
    const playCount = Object.keys(trick.plays || {}).length;
    if (playCount === 4 && !state.trickResultHandled) {
      state.trickResultHandled = true;
      // Only the trick leader evaluates (to avoid 4x writes)
      if (trick.ledBy === state.mySeat) {
        evaluateTrick(trick);
      }
    }
  });
}

/* ─────────────────────────────────────────────
   HIGHLIGHT playable cards (green border)
   — cards that follow led suit glow green
   — if no led suit, all cards playable
───────────────────────────────────────────────*/
function highlightPlayableCards() {
  const cards = document.querySelectorAll("#hand-bottom .hand-card");

  if (!state.ledSuit) {
    // Leading a new trick — all cards are valid, play anything freely
    cards.forEach(el => {
      el.classList.add("playable");
      el.classList.remove("card-disabled", "must-follow", "rang-card");
    });
    return;
  }

  // A suit has been led — check if I have that suit
  const hasLedSuit = state.myHand.some(c => c.suit === state.ledSuit);

  if (!hasLedSuit) {
    // I have no led suit — I can play anything freely
    // Highlight Rang (trump) cards with a gold glow so player knows their power cards
    cards.forEach((el, i) => {
      const card = state.myHand[i];
      if (!card) return;
      el.classList.add("playable");
      el.classList.remove("card-disabled", "must-follow");
      if (card.suit === state.currentRang) {
        el.classList.add("rang-card");
      } else {
        el.classList.remove("rang-card");
      }
    });
    return;
  }

  // I DO have the led suit — I MUST follow
  // Only led-suit cards are clickable; all others are greyed out and disabled
  cards.forEach((el, i) => {
    const card = state.myHand[i];
    if (!card) return;
    if (card.suit === state.ledSuit) {
      // Valid card — highlight it, keep it clickable
      el.classList.add("playable", "must-follow");
      el.classList.remove("card-disabled", "rang-card");
    } else {
      // Invalid card — grey it out and make it unclickable
      el.classList.add("card-disabled");
      el.classList.remove("playable", "must-follow", "rang-card");
      el.onclick = null; // physically prevent clicking
    }
  });
}

/* ─────────────────────────────────────────────
   RENDER played cards on the table
───────────────────────────────────────────────*/
function renderPlayedCards(plays) {
  ["top","bottom","left","right"].forEach(seat => {
    const zone = document.getElementById("play-" + seat);
    if (!zone) return;
    zone.innerHTML = "";
    if (plays[seat]) {
      const card = plays[seat];
      const el = document.createElement("div");
      el.className = "played-card " + (card.isRed ? "red" : "black");
      el.innerHTML = `<span>${card.rank}</span><span>${card.suit}</span>`;
      zone.appendChild(el);
    }
  });
}

/* ─────────────────────────────────────────────
   EVALUATE TRICK — called by ledBy player only
───────────────────────────────────────────────*/
function evaluateTrick(trick) {
  const plays   = trick.plays;
  const ledSuit = trick.ledSuit;
  const rang    = state.currentRang;

  // Find winner
  let winnerSeat = null;
  let winnerVal  = -1;

  Object.entries(plays).forEach(([seat, card]) => {
    // Only rang cards and led suit cards can win
    const isRang = card.suit === rang;
    const isLed  = card.suit === ledSuit;
    if (!isRang && !isLed) return; // other suits never win

    // Determine value
    const val = RANK_VALUE[card.rank];

    // Rang beats led suit
    if (isRang) {
      if (winnerSeat === null || !plays[winnerSeat] ||
          plays[winnerSeat].suit !== rang || val > winnerVal) {
        // Only replace if no rang yet, or this rang is higher
        const prevIsRang = winnerSeat && plays[winnerSeat].suit === rang;
        if (!prevIsRang || val > winnerVal) {
          winnerSeat = seat;
          winnerVal  = val;
        }
      }
    } else if (isLed) {
      // Led suit — only wins if no rang played yet
      const anyRang = Object.values(plays).some(c => c.suit === rang);
      if (!anyRang && val > winnerVal) {
        winnerSeat = seat;
        winnerVal  = val;
      }
    }
  });

  // Safety fallback
  if (!winnerSeat) winnerSeat = trick.ledBy;

  // Write result
  state.roomRef.child("trickResult").set({
    winner:   winnerSeat,
    trickNum: trick.trickNum || state.trickNum,
    ts:       Date.now()
  });
}

/* ─────────────────────────────────────────────
   LISTEN TO TRICK RESULT
───────────────────────────────────────────────*/
function listenToTrickResult() {
  state.roomRef.child("trickResult").on("value", snap => {
    if (!snap.exists()) return;
    const result = snap.val();

    // Guard against old results
    if (result.trickNum !== state.trickNum) return;
    if (state._lastHandledTrick === state.trickNum) return;
    state._lastHandledTrick = state.trickNum;

    const winner = result.winner;

    // Show winner toast
    const winnerName = getSeatName(winner);
    showToast(winnerName + " wins the trick! 🃏", "success");

    // Update trick counts
    const tbSeats = ["top","bottom"];
    const lrSeats = ["left","right"];
    if (tbSeats.includes(winner)) state.tricksTB++;
    else state.tricksLR++;

    // Update score display
    updateScoreDisplay();

    // Highlight winner's play zone briefly
    const zone = document.getElementById("play-" + winner);
    if (zone) zone.classList.add("trick-winner");

    setTimeout(() => {
      // Clear play zones
      ["top","bottom","left","right"].forEach(s => {
        const z = document.getElementById("play-" + s);
        if (z) { z.innerHTML = ""; z.classList.remove("trick-winner"); }
      });

      state.trickNum++;
      state.trickResultHandled = false;

      // Check if round is over (7 tricks)
      if (state.tricksTB === 7 || state.tricksLR === 7) {
        if (winner === state.mySeat || result.winner === state.mySeat) {
          // The trick winner's screen evaluates round end
        }
        // Everyone evaluates round — guarded by roundOverHandled
        if (!state.roundOverHandled) {
          state.roundOverHandled = true;
          evaluateRoundEnd();
        }
        return;
      }

      // Next trick — winner leads
      state.currentTurn = winner;
      state.ledSuit = null;
      state.trickPlays = {};
      state.trickResultHandled = false;

      // Only winner writes next trick node
      if (state.mySeat === winner) {
        state.roomRef.child("trick").set({
          plays: {}, ledSuit: null, ledBy: winner,
          turn: winner, trickNum: state.trickNum
        });
        state.roomRef.child("trickResult").remove();
      }
    }, 2000);
  });
}

// handleCheat() removed — invalid cards are greyed out and unclickable,
// making cheating physically impossible.

/* ─────────────────────────────────────────────
   EVALUATE ROUND END
───────────────────────────────────────────────*/
function evaluateRoundEnd() {
  const tbWon = state.tricksTB === 7;
  const lrWon = state.tricksLR === 7;
  const winnerTeam = tbWon ? "tb" : "lr";

  const tbSeats    = ["top","bottom"];
  const zTeamTB    = tbSeats.includes(state.Z);
  const zTeamWon   = (zTeamTB && tbWon) || (!zTeamTB && lrWon);
  const dealTeamWon = !zTeamWon;

  // Loser tricks = how many tricks the LOSING team got
  const loserTricks = tbWon ? state.tricksLR : state.tricksTB;

  let type = "normal";
  let pts  = 1;

  if (loserTricks === 0 && zTeamWon)   { type = "kot";     pts = 3; }
  if (loserTricks === 0 && dealTeamWon) { type = "rangkot"; pts = 7; }

  // ── NEXT RANG CHOOSER (fully automatic) ──────────────────────────
  // Normal win  → same Rang Chooser (state.Z stays)
  // Kot         → Rang Chooser's partner
  // Normal loss → Dealer's partner
  // Rang Kot    → Dealer himself
  const PARTNER_MAP = { top:"bottom", bottom:"top", left:"right", right:"left" };
  let nextRangChooserSeat;
  if (type === "normal" && zTeamWon) {
    nextRangChooserSeat = state.Z;                    // same Rang Chooser
  } else if (type === "kot") {
    nextRangChooserSeat = PARTNER_MAP[state.Z];       // Rang Chooser's partner
  } else if (type === "normal" && dealTeamWon) {
    nextRangChooserSeat = PARTNER_MAP[state.D];       // Dealer's partner
  } else if (type === "rangkot") {
    nextRangChooserSeat = state.D;                    // Dealer himself
  }
  const nextRangChooserName = getSeatName(nextRangChooserSeat);

  // Only Rang Chooser (Z) writes roundOver to avoid duplicate writes
  if (state.mySeat === state.Z) {
    state.roomRef.child("roundOver").set({
      winner: winnerTeam, type, pts,
      nextZ: nextRangChooserSeat,
      nextZName: nextRangChooserName,
      ts: Date.now()
    });
  }
}

/* ─────────────────────────────────────────────
   LISTEN TO ROUND OVER
───────────────────────────────────────────────*/
function listenToRoundOver() {
  state.roomRef.child("roundOver").on("value", snap => {
    if (!snap.exists()) return;
    if (state._roundOverShown) return;
    state._roundOverShown = true;

    const r = snap.val();
    showRoundOverScreen(r);
  });
}

function showRoundOverScreen(r) {
  // Stop trick listeners
  state.roomRef.child("trick").off();
  state.roomRef.child("trickResult").off();
  disableMyCards();

  const tbSeats   = ["top","bottom"];
  const zTeamTB   = tbSeats.includes(state.Z);
  const zTeam     = zTeamTB ? "tb" : "lr";
  const dealTeam  = zTeamTB ? "lr" : "tb";

  const winnerTeamLabel = getTeamLabel(r.winner);

  // Update score in Firebase (only Z writes)
  if (state.mySeat === state.Z) {
    state.roomRef.child("score").once("value").then(snap => {
      const score = snap.val() || { tb: 0, lr: 0 };
      score[r.winner] = (score[r.winner] || 0) + r.pts;
      state.roomRef.child("score").set(score);
    });
  }

  // Show result overlay
  const typeLabels = {
    normal:  "Win! 🎉",
    kot:     "KOT! 🏆 (3 pts)",
    rangkot: "RANG KOT! 👑 (7 pts)",
  };

  const msg = winnerTeamLabel + " — " + (typeLabels[r.type] || "Win!");
  showToast(msg, "success");

  // Show round over panel after 1.5s
  setTimeout(() => {
    showRoundOverPanel(r, winnerTeamLabel);
  }, 1500);
}

function showRoundOverPanel(r, winnerLabel) {
  const panel = document.createElement("div");
  panel.id = "round-over-panel";
  panel.className = "round-over-panel";

  const typeLabels = {
    normal:  "WIN",
    kot:     "KOT — 3 Points",
    rangkot: "RANG KOT — 7 Points",
  };

  // Next Rang Chooser stored in roundOver by evaluateRoundEnd
  const nextZName = r.nextZName || getSeatName(state.Z);
  const nextZSeat = r.nextZ     || state.Z;
  const nextDealerSeat = LEFT_OF[nextZSeat];
  const nextDealerName = getSeatName(nextDealerSeat);

  panel.innerHTML = `
    <div class="round-over-box">
      <h2 class="round-over-title">${winnerLabel} Team Wins!</h2>
      <p class="round-over-type">${typeLabels[r.type] || "WIN"}</p>
      <div class="round-score-row">
        <div class="round-score-item">
          <span class="round-score-label" id="panel-label-tb">—</span>
          <span class="round-score-val" id="panel-score-tb">—</span>
        </div>
        <div class="round-score-item">
          <span class="round-score-label" id="panel-label-lr">—</span>
          <span class="round-score-val" id="panel-score-lr">—</span>
        </div>
      </div>
      <div class="next-round-info">
        <p>👑 Next Rang Chooser: <strong>${nextZName}</strong></p>
        <p>🃏 Next Dealer: <strong>${nextDealerName}</strong> (left of ${nextZName})</p>
      </div>
      <button class="btn btn-primary" id="btn-next-round">▶ Continue</button>
    </div>
  `;
  document.body.appendChild(panel);

  // Load latest score
  state.roomRef.child("score").on("value", snap => {
    const score = snap.val() || { tb: 0, lr: 0 };
    const tbEl = document.getElementById("panel-score-tb");
    const lrEl = document.getElementById("panel-score-lr");
    if (tbEl) tbEl.textContent = score.tb || 0;
    if (lrEl) lrEl.textContent = score.lr || 0;
  });
  // Apply custom team names to panel labels
  const _tbLbl = document.getElementById("panel-label-tb");
  const _lrLbl = document.getElementById("panel-label-lr");
  if (_tbLbl) _tbLbl.textContent = getTeamLabel("tb");
  if (_lrLbl) _lrLbl.textContent = getTeamLabel("lr");

  // ANY player can click Continue — first click wins, others ignored via Firebase guard
  document.getElementById("btn-next-round")?.addEventListener("click", () => {
    document.getElementById("btn-next-round").disabled = true;
    // Write newRound — listenToNewRound on all screens will pick this up
    state.roomRef.child("newRound").set({
      newZ: nextZSeat, newZName: nextZName, ts: Date.now()
    });
  });
}

/* ─────────────────────────────────────────────
   LISTEN TO NEW ROUND — triggered by new Z
───────────────────────────────────────────────*/
function listenToNewRound() {
  // Always detach old listener first to avoid duplicate listeners piling up
  state.roomRef.child("newRound").off();
  state.roomRef.child("newRound").on("value", snap => {
    if (!snap.exists()) return;
    if (state._newRoundHandled) return;
    state._newRoundHandled = true;
    const { newZ, newZName } = snap.val();
    startNewRound(newZ, newZName);
  });
}

function startNewRound(newZSeat, newZName) {
  // Remove round over panel
  const panel = document.getElementById("round-over-panel");
  if (panel) panel.remove();

  // Clean up all Firebase nodes from last round
  // dealer node no longer used (dealer is automatic) but clean it up too
  ["trick","trickResult","roundOver","newRound","hands",
   "dealPhase","finalDeck","shufflePhase","rangSuit","revealPopup","dealer",
   "redealRequest","redealApproved"].forEach(k =>
    state.roomRef.child(k).remove()
  );

  // Reset ALL gameplay state
  state.dealingStarted       = false;
  state.shuffleStarted       = false;
  state.dealerPickHandled    = false;
  state.rangChosen           = false;
  state.currentRang          = null;
  state.allHands             = null;
  state.myHand               = [];
  state.trickNum             = 0;
  state.tricksTB             = 0;
  state.tricksLR             = 0;
  state.currentTurn          = null;
  state.trickPlays           = {};
  state.ledSuit              = null;
  state.roundOverHandled     = false;
  state._roundOverShown      = false;
  // _newRoundHandled stays true — listenToNewRound will re-set it up for next round
  state._lastHandledTrick    = -1;
  state.trickResultHandled   = false;
  state._revealHandled_partner = false;
  state._revealHandled_own     = false;
  state._handDisplayed         = false;
  state._first5Shown           = false;
  state._suitPickerShown       = false;
  state.playedCardIndices      = new Set();
  state.redealRequested        = false;
  state._redealPopupShown      = false;

  // Update Z locally
  state.zorWinnerSeat = newZSeat;
  state.zorWinnerName = newZName;
  state.isZorWinner   = (state.mySeat === newZSeat);

  // Write zorWinner to Firebase (only one player writes to avoid duplicates)
  // Use the first player alphabetically by seat to pick one writer
  const allSeats = ["bottom","left","right","top"];
  const writerSeat = allSeats[0]; // bottom always writes if present, else first seated
  // Simpler: use Z (new rang chooser) — they're guaranteed to be in the game
  if (state.mySeat === newZSeat) {
    state.roomRef.child("zorWinner").set({
      seat: newZSeat, name: newZName,
      playerId: "", card: ""
    });
  }

  // Clear cards from table
  document.getElementById("hand-bottom").innerHTML = "";
  ["top","left","right"].forEach(s => {
    const el = document.getElementById("hand-" + s);
    if (el) el.innerHTML = "";
  });
  ["top","bottom","left","right"].forEach(s => {
    const z = document.getElementById("play-" + s);
    if (z) z.innerHTML = "";
  });

  // Hide rang banner
  document.getElementById("rang-banner").classList.add("hidden");
  document.getElementById("btn-hide-cards").style.display = "none";
  hideDealStatus();

  showToast(newZName + " is the new Rang Chooser! 👑", "success");
  refreshScoreBarLabels();

  // Dealer is automatic — person to new Rang Chooser's left. Go straight to shuffle.
  updatePhaseDisplay("dealing");
  const newDealerSeat = LEFT_OF[newZSeat];
  const newDealerName = getSeatName(newDealerSeat);
  showToast(newDealerName + " is the new Dealer!", "success");

  // Small delay so players can read the toast, then start shuffle
  setTimeout(() => startShufflePhase(), 1500);

  // Re-attach newRound listener for future rounds (round 3, 4, 5...)
  setTimeout(() => {
    state._newRoundHandled = false;
    listenToNewRound();
  }, 2000);
}

// Dealer is always automatic (LEFT_OF Rang Chooser) — no pick UI or polling needed

/* ─────────────────────────────────────────────
   SCORE DISPLAY
───────────────────────────────────────────────*/
function updateScoreDisplay() {
  document.getElementById("score-tb").textContent = state.tricksTB;
  document.getElementById("score-lr").textContent = state.tricksLR;
}

// Also sync score from Firebase
function listenToScore() {
  state.roomRef.child("score").on("value", snap => {
    if (!snap.exists()) return;
    const score = snap.val();
    document.getElementById("score-tb").textContent = score.tb || 0;
    document.getElementById("score-lr").textContent = score.lr || 0;
  });
}

/* ─────────────────────────────────────────────
   TURN INDICATOR
───────────────────────────────────────────────*/
function updateTurnIndicator() {
  ["top","bottom","left","right"].forEach(seat => {
    const el = document.getElementById("seat-" + seat);
    if (el) el.classList.toggle("active-turn", seat === state.currentTurn);
  });
  const name = getSeatName(state.currentTurn);
  setDealStatus(state.currentTurn === state.mySeat ? "Your turn! Play a card." : name + "'s turn…");
}

/* ─────────────────────────────────────────────
   HELPER — get display name of a seat
───────────────────────────────────────────────*/
function getSeatName(seat) {
  const el = document.getElementById("name-" + seat);
  return el ? el.textContent.replace(" (You)", "") : seat;
}

// Alias used during zor phase when we need dealer name before shuffle starts
function getSeatNameFromSeats(seat) {
  return getSeatName(seat);
}