import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  update,
  get,
  onValue,
  onDisconnect,
  remove
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyCoBHXobrq_z2EX0XCscrgtxdPb5pgl16w",
  authDomain: "manhunt-5da86.firebaseapp.com",
  databaseURL: "https://manhunt-5da86-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "manhunt-5da86",
  storageBucket: "manhunt-5da86.firebasestorage.app",
  messagingSenderId: "769575679621",
  appId: "1:769575679621:web:1013b84e840214aff21bec",
  measurementId: "G-NKRYK2BYH"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const PLAYER_SESSION_KEY = "manhunt-player-session";
const BARCELONA = [41.3874, 2.1686];
const $ = (id) => document.getElementById(id);
const ui = {
  landing: $("landing"), game: $("game"), name: $("player-name"), joinCode: $("join-code"),
  create: $("create-room"), join: $("join-room"), demo: $("demo-mode"), error: $("landing-error"),
  roomCode: $("room-code-display"), phase: $("phase-display"), gameTimer: $("game-timer"),
  pingTimer: $("ping-timer"), pingTimerLabel: $("ping-timer-label"),
  pocketPingLabel: $("pocket-ping-label"), accuracy: $("accuracy-display"), pocket: $("pocket-toggle"),
  alert: $("boundary-alert"), mapHint: $("map-hint"), lobby: $("lobby-panel"),
  playerList: $("player-list"), count: $("player-count"), hostControls: $("host-controls"),
  guestWaiting: $("guest-waiting"), connection: $("connection-state"), headstart: $("headstart-input"),
  duration: $("duration-input"), ping: $("ping-input"), pingReveal: $("ping-reveal-input"), radius: $("radius-input"),
  radiusValue: $("radius-value"), boundaryInstruction: $("boundary-instruction"),
  start: $("start-game"), banner: $("game-banner"), pocketOverlay: $("pocket-overlay"),
  pocketPhase: $("pocket-phase"), pocketTime: $("pocket-time"), pocketPing: $("pocket-ping"),
  runnerCount: $("runner-count"), catchActions: $("catch-actions"), catchAction: $("catch-action"),
  runnerCodeModal: $("runner-code-modal"), runnerCatchCode: $("runner-catch-code"),
  runnerCodeCancel: $("runner-code-cancel"),
  hunterCatchModal: $("hunter-catch-modal"), hunterCatchCode: $("hunter-catch-code"),
  hunterCatchError: $("hunter-catch-error"), hunterCatchCancel: $("hunter-catch-cancel"),
  confirmCatch: $("confirm-catch"), demoCatchHint: $("demo-catch-hint"),
  demoEndGame: $("demo-end-game"), replayPanel: $("replay-panel"), replayWinner: $("replay-winner"),
  replayMyRoute: $("replay-my-route"), replayAllPlayers: $("replay-all-players"),
  replayPlay: $("replay-play"), replaySlider: $("replay-slider"),
  replayCurrentTime: $("replay-current-time"), replayEndTime: $("replay-end-time"),
  replayStatus: $("replay-status"), replayEmpty: $("replay-empty"),
  selfCaughtBanner: $("self-caught-banner"),
  toast: $("toast")
};

const state = {
  roomCode: null, playerId: null, playerName: null, isHost: false, demo: false,
  room: null, players: {}, trails: {}, pingWindow: null, localPosition: null, map: null,
  markers: new Map(), accuracyCircle: null, boundaryCircle: null, boundaryMarker: null,
  watchId: null, wakeLock: null, timerId: null, demoMotionId: null,
  pingInFlight: false, toastTimer: null, pocketMode: false,
  serverTimeOffset: 0, lastNotifiedPingId: null, lastRenderedPingLive: false,
  pingStartTimeout: null, audioContext: null,
  gpsStatus: "SEARCHING", gpsMode: "high",
  unsubscribers: [], currentPhase: "lobby", squadVisible: false,
  finishInFlight: false, demoCatchTarget: null,
  replayView: "mine", replayPlaying: false, replaySpeed: 1, replayTime: 0,
  replayStartAt: 0, replayEndAt: 0, replayLastTick: 0, replayGameId: null,
  replayLayers: new Map()
};

function playerPath(playerId = state.playerId) {
  return `rooms/${state.roomCode}/players/${playerId}`;
}

function playerName() {
  return ui.name.value.trim().slice(0, 24);
}

function showLandingError(message) {
  ui.error.textContent = message;
  ui.error.hidden = false;
}

function clearLandingError() {
  ui.error.textContent = "";
  ui.error.hidden = true;
}

function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add("visible");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => ui.toast.classList.remove("visible"), 3600);
}

function makeId() {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "");
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
}

function safeNumber(input, minimum, maximum) {
  const value = Number(input.value);
  if (!Number.isFinite(value)) return minimum;
  return Math.min(maximum, Math.max(minimum, value));
}

function serverNow() {
  return Date.now() + state.serverTimeOffset;
}

function savePlayerSession(roomCode, playerId, name, team) {
  if (state.demo) return;
  try {
    localStorage.setItem(PLAYER_SESSION_KEY, JSON.stringify({
      roomCode, playerId, name, team: team === "hunter" ? "hunter" : "runner"
    }));
  } catch (error) {
    showToast(`Could not save this session on your device: ${error.message}`);
  }
}

function clearPlayerSession() {
  try {
    localStorage.removeItem(PLAYER_SESSION_KEY);
  } catch (error) {
    showToast(`Could not clear this device's saved session: ${error.message}`);
  }
}

function readPlayerSession() {
  let serialized;
  try {
    serialized = localStorage.getItem(PLAYER_SESSION_KEY);
  } catch (error) {
    showLandingError(`Could not read the saved session: ${error.message}`);
    return null;
  }
  if (!serialized) return null;
  try {
    const saved = JSON.parse(serialized);
    if (!saved || typeof saved.roomCode !== "string" || !/^[A-HJ-NP-Z2-9]{4}$/.test(saved.roomCode)
      || typeof saved.playerId !== "string" || !saved.playerId
      || typeof saved.name !== "string" || !saved.name.trim()
      || !["hunter", "runner"].includes(saved.team)) {
      showLandingError("Saved session data is invalid. Leave this room or clear this site's stored data to continue.");
      return null;
    }
    return saved;
  } catch (error) {
    showLandingError(`Could not read the saved session: ${error.message}`);
    return null;
  }
}

function normalizeTrail(rawTrail) {
  const entries = Array.isArray(rawTrail)
    ? rawTrail.map((point, index) => [index, point])
    : Object.entries(rawTrail || {});
  return entries
    .filter(([, point]) => point && Number.isFinite(point.lat) && Number.isFinite(point.lng) && Number.isFinite(point.t))
    .sort((a, b) => a[1].t - b[1].t || Number(a[0]) - Number(b[0]))
    .map(([, point]) => ({
      lat: Number(point.lat), lng: Number(point.lng), t: Number(point.t), caught: point.caught === true
    }));
}

function normalizeTrails(rawTrails) {
  return Object.fromEntries(Object.entries(rawTrails || {})
    .map(([playerId, trail]) => [playerId, normalizeTrail(trail)]));
}

async function createRoom() {
  const name = playerName();
  if (!name) return showLandingError("Enter a callsign before creating a room.");
  setEntryBusy(true);
  clearLandingError();
  try {
    let code;
    let exists = true;
    for (let attempt = 0; attempt < 8 && exists; attempt += 1) {
      code = makeRoomCode();
      const snapshot = await get(ref(db, `rooms/${code}`));
      exists = snapshot.exists();
    }
    if (exists) throw new Error("Could not reserve a room code. Please try again.");
    const id = makeId();
    const now = Date.now();
    const room = {
      hostId: id,
      createdAt: now,
      settings: { headStartMinutes: 3, durationMinutes: 60, pingIntervalSeconds: 60, pingRevealSec: 5, boundary: null },
      game: null,
      players: { [id]: { name, role: "runner", online: true, joinedAt: now } }
    };
    await set(ref(db, `rooms/${code}`), room);
    await enterRoom(code, id, name, true, false, room);
  } catch (error) {
    showLandingError(error.message || "Unable to create room. Check the Firebase database configuration and rules.");
  } finally {
    setEntryBusy(false);
  }
}

async function joinRoom() {
  const name = playerName();
  const code = ui.joinCode.value.trim().toUpperCase();
  if (!name) return showLandingError("Enter a callsign before joining.");
  if (!/^[A-HJ-NP-Z2-9]{4}$/.test(code)) return showLandingError("Enter a valid 4-character room code.");
  setEntryBusy(true);
  clearLandingError();
  try {
    const roomRef = ref(db, `rooms/${code}`);
    const snapshot = await get(roomRef);
    if (!snapshot.exists()) throw new Error("Room not found. Check the code with the host.");
    const room = snapshot.val();
    if (room.game && room.game.startedAt) throw new Error("This game has already started and is no longer accepting players.");
    const id = makeId();
    await enterRoom(code, id, name, room.hostId === id, false, room);
  } catch (error) {
    showLandingError(error.message || "Unable to join room. Check your connection and Firebase rules.");
  } finally {
    setEntryBusy(false);
  }
}

function setEntryBusy(busy) {
  ui.create.disabled = busy;
  ui.join.disabled = busy;
  ui.create.textContent = busy ? "Connecting…" : "Create room ↗";
}

async function enterRoom(code, id, name, isHost, demo = false, roomData = null, savedTeam = null) {
  state.roomCode = code;
  state.playerId = id;
  state.playerName = name;
  state.isHost = roomData ? roomData.hostId === id : isHost;
  state.demo = demo;
  state.gpsStatus = "SEARCHING";
  state.gpsMode = "high";
  ui.accuracy.textContent = "SEARCHING";
  if (!state.timerId) state.timerId = setInterval(timerTick, 200);
  ui.roomCode.textContent = code;
  ui.landing.hidden = true;
  ui.game.hidden = false;
  initializeMap();

  if (demo) {
    setupDemo();
    return;
  }

  const priorPlayer = roomData && roomData.players && roomData.players[id] || {};
  const role = priorPlayer.role === "hunter" || priorPlayer.role === "runner"
    ? priorPlayer.role
    : savedTeam === "hunter" ? "hunter" : "runner";
  const playerRecord = {
    ...priorPlayer,
    name,
    role,
    online: true,
    joinedAt: priorPlayer.joinedAt || Date.now(),
    gpsStatus: "SEARCHING"
  };
  delete playerRecord.lat;
  delete playerRecord.lng;
  delete playerRecord.accuracy;
  delete playerRecord.updatedAt;
  state.room = roomData ? {
    ...roomData,
    players: { ...(roomData.players || {}), [id]: playerRecord }
  } : null;
  state.players = state.room ? state.room.players : {};
  state.trails = normalizeTrails(roomData && roomData.trails || {});
  state.pingWindow = roomData && roomData.pingWindow || null;
  savePlayerSession(code, id, name, role);

  const myRef = ref(db, playerPath());
  try {
    await onDisconnect(myRef).remove();
    await set(myRef, playerRecord);
  } catch (error) {
    cleanupSession();
    ui.game.hidden = true;
    ui.landing.hidden = false;
    throw new Error(`Could not restore your room presence: ${error.message}`);
  }
  state.unsubscribers.push(onValue(ref(db, `rooms/${code}`), (snapshot) => {
    if (!snapshot.exists()) {
      return handleRoomMissing();
    }
    const previousPingId = state.pingWindow && state.pingWindow.pingId;
    const wasSelfCaught = Boolean(state.players[state.playerId] && state.players[state.playerId].caught);
    state.room = snapshot.val();
    state.players = state.room.players || {};
    const currentPlayer = state.players[state.playerId];
    if (currentPlayer) savePlayerSession(code, id, currentPlayer.name || name, currentPlayer.role);
    state.trails = normalizeTrails(state.room.trails || {});
    state.pingWindow = state.room.pingWindow || null;
    if (state.pingWindow && state.pingWindow.pingId !== previousPingId) notifyPing(state.pingWindow);
    if (!wasSelfCaught && state.players[state.playerId]?.caught) handleSelfCaught();
    renderLobby();
    renderBoundary();
    renderPlayers();
    refreshGameState();
  }, (error) => showToast(`Room sync failed: ${error.message}`)));

  state.unsubscribers.push(onValue(ref(db, ".info/serverTimeOffset"), (snapshot) => {
    const offset = Number(snapshot.val());
    state.serverTimeOffset = Number.isFinite(offset) ? offset : 0;
  }));

  state.unsubscribers.push(onValue(ref(db, ".info/connected"), (snapshot) => {
    const connected = snapshot.val() === true;
    ui.connection.classList.toggle("connected", connected);
    ui.connection.innerHTML = `<i></i> ${connected ? "CONNECTED" : "OFFLINE"}`;
    if (connected) update(ref(db, playerPath()), { online: true, disconnectedAt: null }).catch((error) => showToast(`Presence update failed: ${error.message}`));
  }));
  if (!state.players[id]?.caught && getPhase(roomData && roomData.game, serverNow(), state.players) !== "ended") {
    startLocationTracking("high");
  }
}

async function resumeSavedSession() {
  const saved = readPlayerSession();
  if (!saved) return;
  ui.name.value = saved.name;
  ui.joinCode.value = saved.roomCode;
  setEntryBusy(true);
  try {
    const snapshot = await get(ref(db, `rooms/${saved.roomCode}`));
    if (!snapshot.exists()) {
      clearPlayerSession();
      showLandingError("Your saved room no longer exists. Create or join another room.");
      return;
    }
    const room = snapshot.val();
    const player = room.players && room.players[saved.playerId];
    const team = player && ["hunter", "runner"].includes(player.role) ? player.role : saved.team;
    await enterRoom(saved.roomCode, saved.playerId, saved.name, room.hostId === saved.playerId, false, room, team);
  } catch (error) {
    ui.landing.hidden = false;
    ui.game.hidden = true;
    showLandingError(`Could not resume your saved room: ${error.message}`);
  } finally {
    setEntryBusy(false);
  }
}

function handleRoomMissing() {
  clearPlayerSession();
  cleanupSession();
  ui.game.hidden = true;
  ui.landing.hidden = false;
  showLandingError("This room no longer exists. Create or join another room.");
}

function initializeMap() {
  if (state.map) {
    setTimeout(() => state.map.invalidateSize(), 50);
    return;
  }
  if (!window.L) {
    showToast("Map library failed to load. Check your internet connection.");
    return;
  }
  state.map = L.map("map", { zoomControl: false, preferCanvas: true }).setView(BARCELONA, 14);
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 19,
    attribution: "Tiles &copy; Esri"
  }).addTo(state.map);
  state.map.on("click", async (event) => {
    if (!state.isHost || state.currentPhase !== "lobby") return;
    const boundary = { lat: event.latlng.lat, lng: event.latlng.lng, radius: Number(ui.radius.value) };
    if (state.demo) {
      state.room.settings.boundary = boundary;
      renderBoundary();
      return;
    }
    try {
      await update(ref(db, `rooms/${state.roomCode}/settings`), { boundary });
    } catch (error) {
      showToast(`Could not save play zone: ${error.message}`);
    }
  });
  $("locate-me").addEventListener("click", requestFreshPosition);
  $("leave-room").addEventListener("click", leaveRoom);
  setTimeout(() => state.map.invalidateSize(), 100);
}

function renderLobby() {
  const room = state.room || {};
  const players = Object.entries(state.players);
  ui.count.textContent = String(players.length);
  const canEdit = state.isHost && !room.game;
  ui.hostControls.hidden = !canEdit;
  ui.guestWaiting.hidden = canEdit || Boolean(room.game);
  ui.lobby.hidden = Boolean(room.game && state.currentPhase !== "headstart" && !state.squadVisible);
  ui.mapHint.hidden = !(canEdit && !(room.settings && room.settings.boundary));
  if (room.settings) {
    ui.headstart.value = room.settings.headStartMinutes ?? 3;
    ui.duration.value = room.settings.durationMinutes ?? 60;
    ui.ping.value = room.settings.pingIntervalSeconds ?? 60;
    if (document.activeElement !== ui.pingReveal) ui.pingReveal.value = Math.max(5, room.settings.pingRevealSec ?? 5);
    if (room.settings.boundary) ui.radius.value = room.settings.boundary.radius;
  }
  const html = players.map(([id, player]) => {
    const role = player.role === "hunter" ? "hunter" : "runner";
    const caught = role === "runner" && player.caught === true;
    const roleLabel = caught ? "CAUGHT" : role === "hunter" ? "HUNTER" : "RUNNER";
    const roleControl = canEdit
      ? `<button type="button" class="role-button ${role}-role" data-role-id="${escapeHtml(id)}">${roleLabel} ↻</button>`
      : `<span class="${caught ? "caught-badge" : "player-meta"}">${roleLabel}</span>`;
    const isSelf = id === state.playerId ? " · YOU" : "";
    const gps = player.gpsStatus || (Number.isFinite(player.accuracy) ? `${Math.round(player.accuracy)}m GPS` : "NO GPS");
    return `<div class="player-row ${caught ? "caught-player" : ""}"><span class="player-icon ${role}"></span><span class="player-name">${escapeHtml(player.name || "Unknown")}${isSelf}</span><span class="player-meta ${player.online ? "" : "offline-label"}">${gps}<br>${player.online ? "ONLINE" : "OFFLINE"}</span>${roleControl}</div>`;
  }).join("");
  ui.playerList.innerHTML = html || `<div class="player-row"><span class="player-name">No players yet</span></div>`;
  ui.playerList.querySelectorAll("[data-role-id]").forEach((button) => {
    button.addEventListener("click", () => changeRole(button.dataset.roleId));
  });
  updateRadiusLabel();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function changeRole(playerId) {
  if (!state.isHost || state.currentPhase !== "lobby") return;
  const player = state.players[playerId];
  if (!player) return;
  const role = player.role === "hunter" ? "runner" : "hunter";
  try {
    if (state.demo) {
      state.players[playerId].role = role;
      renderLobby();
      renderPlayers();
    } else {
      await update(ref(db, playerPath(playerId)), { role });
    }
  } catch (error) {
    showToast(`Could not change role: ${error.message}`);
  }
}

function renderBoundary() {
  if (!state.map) return;
  const boundary = state.room && state.room.settings && state.room.settings.boundary;
  if (state.boundaryCircle) state.map.removeLayer(state.boundaryCircle);
  if (state.boundaryMarker) state.map.removeLayer(state.boundaryMarker);
  state.boundaryCircle = null;
  state.boundaryMarker = null;
  if (!boundary || !Number.isFinite(Number(boundary.lat)) || !Number.isFinite(Number(boundary.lng))) return;
  state.boundaryCircle = L.circle([boundary.lat, boundary.lng], {
    radius: Number(boundary.radius), color: "#41e0d0", weight: 2,
    opacity: .9, fillColor: "#41e0d0", fillOpacity: .07, dashArray: "7 6"
  }).addTo(state.map);
  state.boundaryMarker = L.circleMarker([boundary.lat, boundary.lng], {
    radius: 4, color: "#41e0d0", weight: 2, fillColor: "#091113", fillOpacity: 1
  }).addTo(state.map);
  if (!state.localPosition) state.map.fitBounds(state.boundaryCircle.getBounds(), { padding: [30, 30], maxZoom: 16 });
}

function isPingLive(now = serverNow()) {
  const window = state.pingWindow;
  return state.currentPhase === "active" && Boolean(window)
    && now >= window.startedAt && now <= window.endsAt;
}

function renderPlayers() {
  if (!state.map) return;
  const allowed = new Map();
  const me = state.players[state.playerId] || { name: state.playerName, role: "runner" };
  if (state.localPosition && state.currentPhase !== "ended") {
    allowed.set(state.playerId, { ...me, ...state.localPosition, live: true, self: true });
  }

  if (state.currentPhase === "active") {
    const showOpponents = isPingLive();
    Object.entries(state.players).forEach(([id, player]) => {
      if (id === state.playerId || player.caught || !Number.isFinite(player.lat) || !Number.isFinite(player.lng)) return;
      const sameTeam = (player.role || "runner") === (me.role || "runner");
      if (sameTeam || showOpponents) allowed.set(id, { ...player, live: true });
    });
  } else if (state.currentPhase === "headstart" && me.role === "runner") {
    Object.entries(state.players).forEach(([id, player]) => {
      if (id !== state.playerId && !player.caught && player.role === "runner" && Number.isFinite(player.lat) && Number.isFinite(player.lng)) {
        allowed.set(id, { ...player, live: true });
      }
    });
  }

  allowed.forEach((player, id) => {
    if (!Number.isFinite(player.lat) || !Number.isFinite(player.lng)) return;
    const classes = ["player-marker"];
    if (player.self) classes.push("self-marker");
    if (player.role === "hunter") classes.push("hunter-marker");
    const icon = L.divIcon({ className: "", html: `<span class="${classes.join(" ")}"></span>`, iconSize: [26, 26], iconAnchor: [13, 13] });
    let marker = state.markers.get(id);
    if (!marker) {
      marker = L.marker([player.lat, player.lng], { icon, keyboard: false }).addTo(state.map);
      state.markers.set(id, marker);
    } else {
      marker.setLatLng([player.lat, player.lng]);
      marker.setIcon(icon);
    }
    marker.unbindTooltip();
    marker.bindTooltip(escapeHtml(player.name || "Player"), {
      permanent: true, direction: "top", offset: [0, -11], className: "marker-label"
    });
  });
  Array.from(state.markers.entries()).forEach(([id, marker]) => {
    if (!allowed.has(id)) {
      state.map.removeLayer(marker);
      state.markers.delete(id);
    }
  });

  if (state.localPosition && state.currentPhase !== "ended") {
    if (!state.accuracyCircle) {
      state.accuracyCircle = L.circle([state.localPosition.lat, state.localPosition.lng], {
        radius: state.localPosition.accuracy || 10,
        color: "#41e0d0", weight: 1, opacity: .6, fillColor: "#41e0d0", fillOpacity: .1
      }).addTo(state.map);
    } else {
      state.accuracyCircle.setLatLng([state.localPosition.lat, state.localPosition.lng]);
      state.accuracyCircle.setRadius(state.localPosition.accuracy || 10);
    }
    ui.accuracy.textContent = `${Math.round(state.localPosition.accuracy)} m`;
    checkBoundary();
  } else if (state.accuracyCircle) {
    state.map.removeLayer(state.accuracyCircle);
    state.accuracyCircle = null;
  }
}

function checkBoundary() {
  const boundary = state.room && state.room.settings && state.room.settings.boundary;
  if (!boundary || !state.localPosition) {
    ui.alert.hidden = true;
    return;
  }
  const distance = distanceMeters(state.localPosition.lat, state.localPosition.lng, boundary.lat, boundary.lng);
  ui.alert.hidden = distance <= Number(boundary.radius);
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const rad = (n) => n * Math.PI / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function recordTrailPoint(playerId, position, force = false, caught = false, timestamp = serverNow()) {
  if (!["headstart", "active"].includes(state.currentPhase)) return;
  const player = state.players[playerId];
  if (!force && player && player.caught && timestamp >= player.caughtAt) return;
  if (!Number.isFinite(position.lat) || !Number.isFinite(position.lng)) return;
  const trail = state.trails[playerId] || (state.trails[playerId] = []);
  const previous = trail[trail.length - 1];
  if (!force && previous
    && distanceMeters(previous.lat, previous.lng, position.lat, position.lng) < 5
    && timestamp - previous.t < 5000) return;
  const breadcrumb = { lat: position.lat, lng: position.lng, t: timestamp, caught: Boolean(caught) };
  const index = trail.length;
  trail.push(breadcrumb);
  if (state.demo) return;
  try {
    await update(ref(db, `rooms/${state.roomCode}/trails/${playerId}`), { [String(index)]: breadcrumb });
  } catch (error) {
    if (state.trails[playerId] && state.trails[playerId][index] === breadcrumb) state.trails[playerId].splice(index, 1);
    showToast(`Could not save route breadcrumb: ${error.message}`);
  }
}

async function recordCaughtTrailPoint(playerId, player, caughtAt) {
  const lat = Number.isFinite(player.lat) ? player.lat : player.caughtLat;
  const lng = Number.isFinite(player.lng) ? player.lng : player.caughtLng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const point = { lat, lng, t: caughtAt, caught: true };
  if (state.demo) {
    const trail = state.trails[playerId] || (state.trails[playerId] = []);
    trail.push(point);
    trail.sort((a, b) => a.t - b.t);
    return;
  }
  try {
    const trailRef = ref(db, `rooms/${state.roomCode}/trails/${playerId}`);
    const snapshot = await get(trailRef);
    const trail = normalizeTrail(snapshot.val());
    const index = trail.length;
    trail.push(point);
    state.trails[playerId] = trail;
    await update(trailRef, { [String(index)]: point });
  } catch (error) {
    showToast(`Could not save caught route point: ${error.message}`);
  }
}

const GPS_OPTIONS = {
  high: { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 },
  fallback: { enableHighAccuracy: false, maximumAge: 30000, timeout: 20000 }
};

function gpsErrorStatus(error) {
  if (error.code === 1) return "DENIED";
  if (error.code === 2) return "UNAVAIL";
  if (error.code === 3) return "TIMEOUT";
  return "UNAVAIL";
}

function updateGpsError(error) {
  console.warn("GPS error:", error.code, error.message);
  const status = gpsErrorStatus(error);
  const statusChanged = state.gpsStatus !== status
    || Boolean(state.playerId && state.players[state.playerId]?.gpsStatus !== status);
  state.gpsStatus = status;
  if (state.playerId) {
    const player = state.players[state.playerId] || { name: state.playerName, role: "runner", online: true };
    player.gpsStatus = status;
    state.players[state.playerId] = player;
  }
  ui.accuracy.textContent = status;
  renderLobby();
  if (statusChanged && !state.demo && state.roomCode && state.playerId) {
    update(ref(db, playerPath()), { gpsStatus: status })
      .catch((syncError) => showToast(`Could not sync GPS status: ${syncError.message}`));
  }
}

function handleGpsError(error, source = "watch") {
  updateGpsError(error);
  if (![2, 3].includes(error.code)) {
    if (source === "watch" && state.watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(state.watchId);
      state.watchId = null;
    }
    return;
  }

  if (source === "watch" && state.gpsMode === "high") {
    if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
    state.gpsMode = "fallback";
    startLocationTracking("fallback");
  } else if (source === "current") {
    navigator.geolocation.getCurrentPosition(
      (position) => handleGpsPosition(position, true),
      (fallbackError) => updateGpsError(fallbackError),
      GPS_OPTIONS.fallback
    );
  }
}

async function handleGpsPosition(position, recenter = false) {
  const coords = {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: Math.max(0, Math.round(position.coords.accuracy)),
    updatedAt: Date.now()
  };
  state.localPosition = coords;
  state.gpsStatus = null;
  const player = state.players[state.playerId] || { name: state.playerName, role: "runner", online: true };
  Object.assign(player, coords, { gpsStatus: null });
  state.players[state.playerId] = player;
  ui.accuracy.textContent = `${coords.accuracy} m`;
  if (recenter && state.map) state.map.setView([coords.lat, coords.lng], 17);
  renderLobby();
  renderPlayers();
  await recordTrailPoint(state.playerId, coords, false, Boolean(player.caught));
  if (!state.demo && state.roomCode) {
    try {
      await update(ref(db, playerPath()), { ...coords, gpsStatus: null });
    } catch (error) {
      showToast(`GPS sync failed: ${error.message}`);
    }
  }
}

function startLocationTracking(mode = state.gpsMode) {
  if (!navigator.geolocation) {
    updateGpsError({ code: 2, message: "Geolocation is not available in this browser." });
    return;
  }
  if (state.watchId !== null) return;
  state.gpsMode = mode;
  state.watchId = navigator.geolocation.watchPosition(
    (position) => handleGpsPosition(position),
    (error) => handleGpsError(error, "watch"),
    GPS_OPTIONS[mode]
  );
}

function requestFreshPosition() {
  if (!navigator.geolocation) {
    updateGpsError({ code: 2, message: "Geolocation is not available in this browser." });
    return;
  }
  ui.accuracy.textContent = state.gpsStatus || "SEARCHING";
  navigator.geolocation.getCurrentPosition(
    (position) => handleGpsPosition(position, true),
    (error) => handleGpsError(error, "current"),
    GPS_OPTIONS.high
  );
}

async function requestWakeLock() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible" || state.currentPhase === "lobby" || state.currentPhase === "ended") return;
  try {
    if (state.wakeLock && !state.wakeLock.released) return;
    state.wakeLock = await navigator.wakeLock.request("screen");
    state.wakeLock.addEventListener("release", () => { state.wakeLock = null; });
  } catch (error) {
    showToast(`Screen wake lock unavailable: ${error.message}`);
  }
}

function refreshGameState() {
  const game = state.room && state.room.game;
  const previousPhase = state.currentPhase;
  const nextPhase = getPhase(game, serverNow(), state.players);
  state.currentPhase = nextPhase;
  if (nextPhase === "ended" && previousPhase !== "ended") state.squadVisible = false;
  if (nextPhase === "ended") {
    ui.runnerCodeModal.hidden = true;
    ui.hunterCatchModal.hidden = true;
    if (state.pocketMode) setPocketMode(false);
  }
  renderLobby();
  renderPlayers();
  state.lastRenderedPingLive = isPingLive();
  if (nextPhase !== "lobby" && nextPhase !== "ended") {
    if (!state.demo && !state.players[state.playerId]?.caught) startLocationTracking();
    requestWakeLock();
  } else if (nextPhase === "ended") {
    if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
    if (state.wakeLock) state.wakeLock.release().catch(() => {});
  }
  renderCatchControls();
  const replaying = nextPhase === "ended";
  ui.replayPanel.hidden = !replaying;
  ui.game.classList.toggle("replaying", replaying);
  if (replaying) initializeReplay();
  updateHud();
}

function runnerStats(players = state.players) {
  const runners = Object.values(players).filter((player) => player.role === "runner");
  return {
    total: runners.length,
    remaining: runners.filter((player) => player.caught !== true).length
  };
}

function getGameResult(game, now, players = state.players) {
  if (!game) return null;
  if (game.result) return game.result;
  const counts = runnerStats(players);
  if (counts.total > 0 && counts.remaining === 0) return "HUNTERS WIN";
  if (now >= game.endsAt && counts.remaining > 0) return "RUNNERS WIN";
  return null;
}

function getPhase(game, now, players = state.players) {
  if (!game || !game.startedAt) return "lobby";
  if (getGameResult(game, now, players)) return "ended";
  if (now < game.headStartEndsAt) return "headstart";
  if (now < game.endsAt) return "active";
  return "ended";
}

function formatTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function updateHud() {
  const game = state.room && state.room.game;
  const now = serverNow();
  const phase = state.currentPhase;
  const label = phase === "headstart" ? "HEAD START" : phase.toUpperCase();
  const pingLive = isPingLive(now);
  const pendingPing = phase === "active" && state.pingWindow && now < state.pingWindow.startedAt;
  const counts = runnerStats();
  ui.runnerCount.textContent = `${counts.remaining}/${counts.total}`;
  ui.runnerCount.title = `${counts.remaining}/${counts.total} RUNNERS LEFT`;
  ui.phase.textContent = label;
  ui.phase.className = `phase-value phase-${phase}`;
  if (game) {
    ui.gameTimer.textContent = formatTime(game.endsAt - now);
    if (pingLive) {
      ui.pingTimerLabel.textContent = "PING LIVE";
      ui.pocketPingLabel.textContent = "PING LIVE";
      ui.pingTimer.textContent = `${Math.max(0, Math.ceil((state.pingWindow.endsAt - now) / 1000))}s`;
      ui.pocketPing.textContent = ui.pingTimer.textContent;
    } else {
      const pingTarget = pendingPing ? state.pingWindow.startedAt : game.nextPingAt;
      const pingLabel = pendingPing ? "PING IN" : "NEXT PING";
      ui.pingTimerLabel.textContent = pingLabel;
      ui.pocketPingLabel.textContent = pingLabel;
      ui.pingTimer.textContent = phase === "headstart" ? formatTime(game.headStartEndsAt - now) : phase === "active" ? formatTime(pingTarget - now) : "--:--";
      ui.pocketPing.textContent = ui.pingTimer.textContent;
    }
  } else {
    ui.gameTimer.textContent = "--:--";
    ui.pingTimer.textContent = "--:--";
    ui.pingTimerLabel.textContent = "NEXT PING";
    ui.pocketPingLabel.textContent = "NEXT PING";
  }
  ui.pocketPhase.textContent = label;
  ui.pocketTime.textContent = ui.gameTimer.textContent;
  const self = state.players[state.playerId];
  if (phase === "ended") {
    ui.banner.hidden = true;
  } else if (self && self.caught) {
    ui.banner.hidden = false;
    ui.banner.classList.remove("ping");
    ui.banner.textContent = "YOU'VE BEEN CAUGHT";
  } else if (phase === "headstart") {
    const seconds = Math.max(0, Math.ceil((game.headStartEndsAt - now) / 1000));
    ui.banner.hidden = false;
    ui.banner.classList.remove("ping");
    ui.banner.textContent = state.players[state.playerId]?.role === "hunter"
      ? `HOLD POSITION · RUNNERS HAVE ${seconds}s HEAD START`
      : `HEAD START · ${seconds}s UNTIL HUNTERS RELEASE`;
  } else if (pingLive) {
    ui.banner.hidden = false;
    ui.banner.classList.add("ping");
    ui.banner.textContent = `PING LIVE · ${Math.max(0, Math.ceil((state.pingWindow.endsAt - now) / 1000))}s`;
  } else {
    ui.banner.hidden = true;
  }
}

function renderCatchControls() {
  const me = state.players[state.playerId];
  const active = state.currentPhase === "active";
  const caught = Boolean(me && me.caught);
  const canCatch = active && !caught && me && (me.role === "runner" || me.role === "hunter");
  const canEndDemo = active && state.demo;
  ui.catchActions.hidden = !canCatch && !canEndDemo;
  ui.catchAction.hidden = !canCatch;
  ui.catchActions.classList.toggle("hunter", Boolean(me && me.role === "hunter"));
  ui.catchAction.textContent = "CAUGHT";
  ui.catchAction.setAttribute("aria-label", me && me.role === "hunter" ? "Catch Runner" : "I'm Caught");
  ui.demoEndGame.hidden = !canEndDemo;
  ui.selfCaughtBanner.hidden = !caught;
  if (caught) {
    ui.runnerCodeModal.hidden = true;
    if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
    state.watchId = null;
  }
}

function handleSelfCaught() {
  ui.runnerCodeModal.hidden = true;
  ui.catchActions.hidden = true;
  if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
  state.watchId = null;
  refreshGameState();
}

async function maybeFinishGame(now = serverNow()) {
  const game = state.room && state.room.game;
  if (!state.isHost || !game || !game.startedAt || game.result || state.finishInFlight) return;
  const result = getGameResult(game, now);
  if (!result) return;
  state.finishInFlight = true;
  try {
    if (state.demo) {
      state.room.game.result = result;
      state.room.game.endedAt = now;
      refreshGameState();
    } else {
      await update(ref(db, `rooms/${state.roomCode}/game`), { result, endedAt: now });
    }
  } catch (error) {
    showToast(`Could not finish game: ${error.message}`);
  } finally {
    state.finishInFlight = false;
  }
}

async function startGame() {
  if (!state.isHost || state.currentPhase !== "lobby") return;
  const players = Object.values(state.players);
  const hasRunner = players.some((player) => player.role === "runner");
  const hasHunter = players.some((player) => player.role === "hunter");
  const boundary = state.room.settings && state.room.settings.boundary;
  if (players.length < 2 || !hasRunner || !hasHunter) {
    showToast("Add at least two players and assign both teams before starting.");
    return;
  }
  if (!boundary) {
    showToast("Set the play-zone center by tapping the map.");
    return;
  }
  const headStartMs = safeNumber(ui.headstart, 0, 60) * 60 * 1000;
  const durationMs = safeNumber(ui.duration, 1, 240) * 60 * 1000;
  const pingIntervalMs = safeNumber(ui.ping, 10, 600) * 1000;
  const pingRevealSec = readPingRevealSeconds();
  const now = serverNow();
  const game = {
    startedAt: now,
    headStartEndsAt: now + headStartMs,
    endsAt: now + headStartMs + durationMs,
    pingIntervalMs,
    nextPingAt: now + headStartMs + pingIntervalMs
  };
  try {
    if (state.demo) {
      state.room.game = game;
      state.room.settings.pingRevealSec = pingRevealSec;
    } else {
      await update(ref(db, `rooms/${state.roomCode}`), {
        game,
        "settings/pingRevealSec": pingRevealSec
      });
    }
    refreshGameState();
    if (state.demo) {
      await Promise.all(Object.entries(state.players)
        .filter(([, player]) => Number.isFinite(player.lat) && Number.isFinite(player.lng))
        .map(([playerId, player]) => recordTrailPoint(playerId, player, true, Boolean(player.caught), now)));
    } else {
      startLocationTracking();
    }
    await requestWakeLock();
  } catch (error) {
    showToast(`Could not start game: ${error.message}`);
  }
}

function generateCatchCode() {
  const activeCodes = new Set(Object.values(state.players)
    .filter((player) => player.role === "runner" && !player.caught && player.catchCode)
    .map((player) => String(player.catchCode)));
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const values = new Uint32Array(1);
    crypto.getRandomValues(values);
    const code = String(values[0] % 10000).padStart(4, "0");
    if (!activeCodes.has(code)) return code;
  }
  return null;
}

async function openRunnerCode() {
  const me = state.players[state.playerId];
  if (state.currentPhase !== "active" || !me || me.role !== "runner" || me.caught) return;
  const code = me.catchCode || generateCatchCode();
  if (!code) {
    showToast("Could not generate an available catch code. Try again.");
    return;
  }
  if (!me.catchCode) {
    try {
      if (state.demo) {
        me.catchCode = code;
        me.catchCodeCreatedAt = serverNow();
      } else {
        await update(ref(db, playerPath()), { catchCode: code, catchCodeCreatedAt: serverNow() });
        me.catchCode = code;
        me.catchCodeCreatedAt = serverNow();
      }
    } catch (error) {
      showToast(`Could not create catch code: ${error.message}`);
      return;
    }
  }
  ui.runnerCatchCode.textContent = code;
  ui.runnerCodeModal.hidden = false;
}

async function cancelRunnerCode() {
  const me = state.players[state.playerId];
  ui.runnerCodeModal.hidden = true;
  if (!me || !me.catchCode) return;
  try {
    if (state.demo) {
      me.catchCode = null;
      me.catchCodeCreatedAt = null;
    } else {
      await update(ref(db, playerPath()), { catchCode: null, catchCodeCreatedAt: null });
      me.catchCode = null;
      me.catchCodeCreatedAt = null;
    }
  } catch (error) {
    showToast(`Could not cancel catch code: ${error.message}`);
  }
}

function openHunterCatch() {
  const me = state.players[state.playerId];
  if (state.currentPhase !== "active" || !me || me.role !== "hunter") return;
  ui.hunterCatchCode.value = "";
  ui.hunterCatchError.hidden = true;
  state.demoCatchTarget = null;
  if (state.demo) {
    const candidate = Object.entries(state.players).find(([id, player]) =>
      id.startsWith("demo-runner-") && player.role === "runner" && !player.caught && player.catchCode);
    ui.demoCatchHint.hidden = !candidate;
    if (candidate) {
      state.demoCatchTarget = candidate[0];
      $("demo-catch-code").textContent = String(candidate[1].catchCode);
    }
  } else {
    ui.demoCatchHint.hidden = true;
  }
  ui.hunterCatchModal.hidden = false;
  setTimeout(() => ui.hunterCatchCode.focus(), 0);
}

function closeHunterCatch() {
  ui.hunterCatchModal.hidden = true;
  ui.hunterCatchCode.value = "";
  ui.hunterCatchError.hidden = true;
}

async function confirmCatch() {
  const code = ui.hunterCatchCode.value.trim();
  const hunter = state.players[state.playerId];
  if (state.currentPhase !== "active" || !hunter || hunter.role !== "hunter") return;
  const fail = () => {
    ui.hunterCatchError.hidden = false;
    ui.hunterCatchCode.focus();
  };
  if (!/^\d{4}$/.test(code)) {
    fail();
    return;
  }
  try {
    let players = state.players;
    if (!state.demo) {
      const snapshot = await get(ref(db, `rooms/${state.roomCode}/players`));
      players = snapshot.val() || {};
    }
    const match = Object.entries(players).find(([, player]) =>
      player.role === "runner" && player.caught !== true && String(player.catchCode || "") === code);
    if (!match) {
      fail();
      return;
    }
    const [runnerId, runner] = match;
    const caughtAt = serverNow();
    const caughtLocation = Number.isFinite(runner.lat) && Number.isFinite(runner.lng)
      ? { caughtLat: runner.lat, caughtLng: runner.lng }
      : {};
    const caughtData = {
      caught: true, caughtBy: state.playerId, caughtAt,
      ...caughtLocation,
      catchCode: null, catchCodeCreatedAt: null
    };
    if (state.demo) {
      Object.assign(state.players[runnerId], caughtData);
    } else {
      await update(ref(db, playerPath(runnerId)), caughtData);
      Object.assign(state.players[runnerId], caughtData);
    }
    await recordCaughtTrailPoint(runnerId, caughtData, caughtAt);
    closeHunterCatch();
    showToast(`TAG CONFIRMED: ${runner.name || "Runner"}`);
    if (navigator.vibrate) navigator.vibrate([45, 35, 45]);
    renderLobby();
    renderPlayers();
    refreshGameState();
    maybeFinishGame(caughtAt);
  } catch (error) {
    showToast(`Could not verify catch code: ${error.message}`);
  }
}

function initializeReplay() {
  const game = state.room && state.room.game;
  if (!game || !game.startedAt || !state.map) return;
  const gameId = String(game.startedAt);
  const newGame = state.replayGameId !== gameId;
  if (newGame) {
    state.replayGameId = gameId;
    state.replayStartAt = game.startedAt;
    state.replayEndAt = game.endedAt || game.endsAt;
    state.replayTime = state.replayStartAt;
    state.replayView = "mine";
    state.replaySpeed = 1;
    state.replayPlaying = false;
    state.replayLastTick = 0;
  } else {
    state.replayEndAt = game.endedAt || game.endsAt;
    state.replayTime = Math.min(state.replayTime, state.replayEndAt);
  }
  ui.replayPanel.hidden = false;
  ui.replayWinner.textContent = getGameResult(game, serverNow()) || "GAME ENDED";
  ui.replayEndTime.textContent = formatTime(state.replayEndAt - state.replayStartAt);
  ui.replaySlider.max = "1000";
  ui.replayMyRoute.classList.toggle("active", state.replayView === "mine");
  ui.replayMyRoute.setAttribute("aria-selected", String(state.replayView === "mine"));
  ui.replayAllPlayers.classList.toggle("active", state.replayView === "all");
  ui.replayAllPlayers.setAttribute("aria-selected", String(state.replayView === "all"));
  document.querySelectorAll(".replay-speed").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.speed) === state.replaySpeed);
  });
  if (newGame) fitReplayRoutes();
  renderReplayFrame();
}

function replayPlayerIds() {
  if (state.replayView === "mine") return state.trails[state.playerId]?.length ? [state.playerId] : [];
  return Object.keys(state.trails).filter((playerId) => state.trails[playerId]?.length);
}

function fitReplayRoutes() {
  if (!state.map) return;
  const positions = replayPlayerIds().flatMap((playerId) =>
    (state.trails[playerId] || []).map((point) => [point.lat, point.lng]));
  if (positions.length) state.map.fitBounds(L.latLngBounds(positions), { padding: [45, 45], maxZoom: 17 });
}

function sampleTrailAt(trail, timestamp) {
  const visible = trail.filter((point) => point.t <= timestamp);
  if (!visible.length) return { points: [], current: null };
  const previous = visible[visible.length - 1];
  const next = trail.find((point) => point.t > timestamp);
  if (!next || next.t <= previous.t) return { points: visible.map((point) => [point.lat, point.lng]), current: previous };
  const ratio = Math.min(1, Math.max(0, (timestamp - previous.t) / (next.t - previous.t)));
  const current = {
    lat: previous.lat + (next.lat - previous.lat) * ratio,
    lng: previous.lng + (next.lng - previous.lng) * ratio,
    t: timestamp
  };
  const points = visible.map((point) => [point.lat, point.lng]);
  if (timestamp > previous.t) points.push([current.lat, current.lng]);
  return { points, current };
}

function updateReplayTooltip(marker, text) {
  if (!marker) return;
  if (marker.getTooltip()) marker.setTooltipContent(text);
  else marker.bindTooltip(text, { permanent: true, direction: "top", offset: [0, -6], className: "marker-label" });
}

function createReplayLayer(playerId) {
  const line = L.polyline([], { color: "#3b82f6", weight: 3, opacity: .9 }).addTo(state.map);
  return { line, start: null, head: null, caught: null };
}

function removeReplayLayer(layer) {
  if (!state.map) return;
  [layer.line, layer.start, layer.head, layer.caught].forEach((item) => {
    if (item && state.map.hasLayer(item)) state.map.removeLayer(item);
  });
}

function renderReplayFrame() {
  if (!state.map || !state.room?.game || state.currentPhase !== "ended") return;
  const game = state.room.game;
  const selectedIds = replayPlayerIds();
  const selected = new Set(selectedIds);
  state.replayLayers.forEach((layer, playerId) => {
    if (!selected.has(playerId)) {
      removeReplayLayer(layer);
      state.replayLayers.delete(playerId);
    }
  });

  selectedIds.forEach((playerId) => {
    const trail = state.trails[playerId] || [];
    const player = state.players[playerId] || {};
    const sampled = sampleTrailAt(trail, state.replayTime);
    const catchBreadcrumb = trail.find((point) => point.caught);
    const caughtAt = Number.isFinite(player.caughtAt) ? player.caughtAt : catchBreadcrumb?.t;
    const caughtNow = player.role === "runner" && Number.isFinite(caughtAt) && state.replayTime >= caughtAt;
    const color = player.role === "hunter" ? "#ef4444" : caughtNow ? "#6b7280" : "#3b82f6";
    let layer = state.replayLayers.get(playerId);
    if (!layer) {
      layer = createReplayLayer(playerId);
      state.replayLayers.set(playerId, layer);
    }
    layer.line.setStyle({ color, weight: 3, opacity: .92 });
    layer.line.setLatLngs(sampled.points);

    if (trail.length && state.replayTime >= trail[0].t) {
      const start = [trail[0].lat, trail[0].lng];
      if (!layer.start) {
        layer.start = L.circleMarker(start, {
          radius: 4, color, weight: 2, fillColor: "#0b1115", fillOpacity: 1
        }).addTo(state.map);
      } else {
        layer.start.setLatLng(start);
        layer.start.setStyle({ color });
      }
      updateReplayTooltip(layer.start, "START");
    } else if (layer.start) {
      state.map.removeLayer(layer.start);
      layer.start = null;
    }

    if (sampled.current) {
      const current = [sampled.current.lat, sampled.current.lng];
      if (!layer.head) {
        layer.head = L.circleMarker(current, {
          radius: 5, color: "#f8fafc", weight: 2, fillColor: color, fillOpacity: 1
        }).addTo(state.map);
      } else {
        layer.head.setLatLng(current);
        layer.head.setStyle({ fillColor: color });
      }
      updateReplayTooltip(layer.head, state.replayTime >= state.replayEndAt ? "END" : (player.name || "POSITION"));
    } else if (layer.head) {
      state.map.removeLayer(layer.head);
      layer.head = null;
    }

    const caughtPoint = Number.isFinite(player.caughtLat) && Number.isFinite(player.caughtLng)
      ? [player.caughtLat, player.caughtLng]
      : catchBreadcrumb ? [catchBreadcrumb.lat, catchBreadcrumb.lng] : null;
    if (caughtPoint && Number.isFinite(caughtAt) && state.replayTime >= caughtAt) {
      const icon = L.divIcon({
        className: "",
        html: '<span class="route-caught-marker">CAUGHT</span>',
        iconSize: [54, 20], iconAnchor: [27, 10]
      });
      if (!layer.caught) layer.caught = L.marker(caughtPoint, { icon, keyboard: false }).addTo(state.map);
      else layer.caught.setLatLng(caughtPoint);
    } else if (layer.caught) {
      state.map.removeLayer(layer.caught);
      layer.caught = null;
    }
  });

  const available = selectedIds.some((playerId) => state.trails[playerId]?.length);
  ui.replayEmpty.hidden = available;
  const duration = Math.max(1, state.replayEndAt - state.replayStartAt);
  const progress = Math.min(1, Math.max(0, (state.replayTime - state.replayStartAt) / duration));
  ui.replaySlider.value = String(Math.round(progress * 1000));
  ui.replayCurrentTime.textContent = formatTime(state.replayTime - state.replayStartAt);
  ui.replayPlay.textContent = state.replayPlaying ? "Ⅱ PAUSE" : "▶ PLAY";
  ui.replayStatus.textContent = `${state.replayPlaying ? "PLAYING" : "PAUSED"} · ${state.replaySpeed}x SPEED`;
}

function setReplayView(view) {
  if (view !== "mine" && view !== "all") return;
  state.replayView = view;
  ui.replayMyRoute.classList.toggle("active", view === "mine");
  ui.replayMyRoute.setAttribute("aria-selected", String(view === "mine"));
  ui.replayAllPlayers.classList.toggle("active", view === "all");
  ui.replayAllPlayers.setAttribute("aria-selected", String(view === "all"));
  fitReplayRoutes();
  renderReplayFrame();
}

function toggleReplayPlayback() {
  if (state.replayPlaying) {
    state.replayPlaying = false;
  } else {
    if (state.replayTime >= state.replayEndAt) state.replayTime = state.replayStartAt;
    state.replayPlaying = true;
    state.replayLastTick = performance.now();
  }
  renderReplayFrame();
}

async function endDemoGame() {
  if (!state.demo || state.currentPhase !== "active" || !state.room?.game) return;
  const now = serverNow();
  state.room.game.endsAt = now;
  await maybeFinishGame(now);
}

function scrubReplay(value) {
  state.replayPlaying = false;
  const fraction = Math.min(1, Math.max(0, Number(value) / 1000));
  state.replayTime = state.replayStartAt + (state.replayEndAt - state.replayStartAt) * fraction;
  renderReplayFrame();
}

function tickReplay() {
  if (!state.replayPlaying) return;
  const now = performance.now();
  const elapsed = Math.max(0, now - state.replayLastTick) * state.replaySpeed;
  state.replayLastTick = now;
  state.replayTime = Math.min(state.replayEndAt, state.replayTime + elapsed);
  if (state.replayTime >= state.replayEndAt) state.replayPlaying = false;
  renderReplayFrame();
}

async function maybePublishPing(now) {
  if (!state.isHost || state.demo || state.pingInFlight || state.currentPhase !== "active") return;
  const game = state.room && state.room.game;
  const publishLeadMs = 3000;
  if (!game || now + publishLeadMs < game.nextPingAt) return;
  state.pingInFlight = true;
  try {
    const startedAt = Math.max(game.nextPingAt, now + 1500);
    const pingIntervalMs = game.pingIntervalMs || (state.room.settings.pingIntervalSeconds || 60) * 1000;
    const pingRevealSec = Math.max(5, Number(state.room.settings.pingRevealSec) || 5);
    const pingWindow = {
      startedAt,
      endsAt: startedAt + pingRevealSec * 1000,
      pingId: `${game.startedAt}-${startedAt}`
    };
    const nextPingAt = startedAt + pingIntervalMs;
    await update(ref(db, `rooms/${state.roomCode}`), {
      pingWindow,
      "game/nextPingAt": nextPingAt
    });
    state.room.pingWindow = pingWindow;
    state.room.game.nextPingAt = nextPingAt;
    notifyPing(pingWindow);
  } catch (error) {
    showToast(`Ping failed: ${error.message}`);
  } finally {
    state.pingInFlight = false;
  }
}

function notifyPing(ping) {
  if (!ping || !ping.pingId || state.lastNotifiedPingId === ping.pingId) return;
  state.lastNotifiedPingId = ping.pingId;
  clearTimeout(state.pingStartTimeout);
  const wait = Math.max(0, ping.startedAt - serverNow());
  state.pingStartTimeout = setTimeout(() => {
    if (!state.pingWindow || state.pingWindow.pingId !== ping.pingId || !isPingLive()) return;
    if (navigator.vibrate) navigator.vibrate(60);
    playPingBeep();
    showToast("PING LIVE · opponent locations revealed");
  }, wait);
}

function primeAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  try {
    if (!state.audioContext) state.audioContext = new AudioContextClass();
    if (state.audioContext.state === "suspended") state.audioContext.resume().catch(() => {});
  } catch {
    state.audioContext = null;
  }
}

function playPingBeep() {
  if (!state.audioContext) return;
  const context = state.audioContext;
  const beep = () => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 740;
    gain.gain.setValueAtTime(0.035, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.16);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.16);
  };
  if (context.state === "suspended") context.resume().then(beep).catch(() => {});
  else beep();
}

function timerTick() {
  const previousPhase = state.currentPhase;
  const now = serverNow();
  if (state.demo) {
    state.currentPhase = getPhase(state.room.game, now);
  } else if (state.room) {
    state.currentPhase = getPhase(state.room.game, now);
  }
  if (previousPhase !== state.currentPhase) refreshGameState();
  maybeFinishGame(now);
  const pingLive = isPingLive(now);
  if (pingLive !== state.lastRenderedPingLive) {
    state.lastRenderedPingLive = pingLive;
    renderPlayers();
  }
  maybePublishPing(now);
  tickReplay();
  updateHud();
}

async function leaveRoom() {
  if (!state.demo && state.roomCode && state.playerId) {
    try {
      await remove(ref(db, playerPath()));
    } catch (error) {
      showToast(`Could not remove your room presence: ${error.message}`);
    }
  }
  clearPlayerSession();
  cleanupSession();
  ui.game.hidden = true;
  ui.landing.hidden = false;
  clearLandingError();
}

function cleanupSession() {
  state.unsubscribers.forEach((unsubscribe) => unsubscribe());
  state.unsubscribers = [];
  if (state.watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(state.watchId);
  state.watchId = null;
  clearInterval(state.timerId);
  state.timerId = null;
  clearInterval(state.demoMotionId);
  clearTimeout(state.pingStartTimeout);
  if (state.wakeLock) state.wakeLock.release().catch(() => {});
  state.wakeLock = null;
  state.roomCode = null;
  state.playerId = null;
  state.room = null;
  state.players = {};
  state.trails = {};
  state.pingWindow = null;
  state.localPosition = null;
  state.isHost = false;
  state.demo = false;
  state.pocketMode = false;
  state.currentPhase = "lobby";
  state.lastNotifiedPingId = null;
  state.lastRenderedPingLive = false;
  state.serverTimeOffset = 0;
  state.gpsStatus = "SEARCHING";
  state.gpsMode = "high";
  state.squadVisible = false;
  state.finishInFlight = false;
  state.demoCatchTarget = null;
  state.replayPlaying = false;
  state.replayTime = 0;
  state.replayStartAt = 0;
  state.replayEndAt = 0;
  state.replayLastTick = 0;
  state.replayGameId = null;
  state.replayLayers.forEach(removeReplayLayer);
  state.replayLayers.clear();
  state.markers.forEach((marker) => marker.remove());
  state.markers.clear();
  if (state.accuracyCircle) state.accuracyCircle.remove();
  if (state.boundaryCircle) state.boundaryCircle.remove();
  if (state.boundaryMarker) state.boundaryMarker.remove();
  if (state.map) state.map.remove();
  state.accuracyCircle = null;
  state.boundaryCircle = null;
  state.boundaryMarker = null;
  ui.pocketOverlay.hidden = true;
  ui.runnerCodeModal.hidden = true;
  ui.hunterCatchModal.hidden = true;
  ui.catchActions.hidden = true;
  ui.replayPanel.hidden = true;
  ui.game.classList.remove("replaying");
  ui.game.classList.remove("pocketing");
  state.map = null;
}

function readPingRevealSeconds() {
  const value = Number(ui.pingReveal.value);
  const seconds = Number.isFinite(value) ? Math.max(5, Math.floor(value)) : 5;
  ui.pingReveal.value = String(seconds);
  return seconds;
}

async function savePingRevealSetting() {
  if (!state.isHost || state.currentPhase !== "lobby" || !state.roomCode) return;
  const pingRevealSec = readPingRevealSeconds();
  try {
    if (state.demo) {
      state.room.settings.pingRevealSec = pingRevealSec;
    } else {
      await update(ref(db, `rooms/${state.roomCode}/settings`), { pingRevealSec });
    }
  } catch (error) {
    showToast(`Could not save ping live duration: ${error.message}`);
  }
}

function updateRadiusLabel() {
  const radius = Number(ui.radius.value);
  ui.radiusValue.textContent = radius.toLocaleString();
  if (state.isHost && state.currentPhase === "lobby" && state.room?.settings?.boundary) {
    const boundary = { ...state.room.settings.boundary, radius };
    if (state.demo) {
      state.room.settings.boundary = boundary;
      renderBoundary();
    } else {
      update(ref(db, `rooms/${state.roomCode}/settings/boundary`), { radius })
        .catch((error) => showToast(`Could not update play-zone radius: ${error.message}`));
    }
  }
}

function setPocketMode(enabled) {
  state.pocketMode = enabled;
  ui.pocketOverlay.hidden = !enabled;
  ui.game.classList.toggle("pocketing", enabled);
}

function handleCatchAction() {
  const me = state.players[state.playerId];
  if (!me || me.caught || state.currentPhase !== "active") return;
  if (me.role === "runner") openRunnerCode();
  else if (me.role === "hunter") openHunterCatch();
}

function updateCatchInput(value) {
  ui.hunterCatchCode.value = String(value).replace(/\D/g, "").slice(0, 4);
  ui.hunterCatchError.hidden = true;
}

function useKeypadKey(key) {
  const value = ui.hunterCatchCode.value;
  if (key === "clear") updateCatchInput("");
  else if (key === "backspace") updateCatchInput(value.slice(0, -1));
  else if (/^\d$/.test(key) && value.length < 4) updateCatchInput(value + key);
}

function setupDemo() {
  const id = state.playerId;
  const fakePlayers = [
    { id: "demo-runner-1", name: "ROOK", role: "runner", angle: .7 },
    { id: "demo-runner-2", name: "NOVA", role: "runner", angle: 2.4 },
    { id: "demo-hunter-1", name: "VOLT", role: "hunter", angle: 3.6 },
    { id: "demo-hunter-2", name: "ECHO", role: "hunter", angle: 4.7 },
    { id: "demo-hunter-3", name: "MOTH", role: "hunter", angle: 5.5 }
  ];
  state.players = {
    [id]: { name: state.playerName, role: "runner", online: true, joinedAt: Date.now() },
    ...Object.fromEntries(fakePlayers.map((player) => [player.id, {
      ...player,
      online: true,
      ...(player.role === "runner" ? {
        catchCode: player.id === "demo-runner-1" ? "4829" : "1736",
        catchCodeCreatedAt: Date.now()
      } : {})
    }]))
  };
  state.trails = Object.fromEntries(Object.keys(state.players).map((playerId) => [playerId, []]));
  state.room = {
    hostId: id,
    settings: { headStartMinutes: 0, durationMinutes: 10, pingIntervalSeconds: 15, pingRevealSec: 5, boundary: { lat: BARCELONA[0], lng: BARCELONA[1], radius: 1800 } },
    game: null,
    pingWindow: null
  };
  state.isHost = true;
  ui.connection.classList.add("connected");
  ui.connection.innerHTML = "<i></i> LOCAL DEMO";
  ui.headstart.value = "0";
  ui.duration.value = "10";
  ui.ping.value = "15";
  ui.pingReveal.value = "5";
  ui.radius.value = "1800";
  ui.mapHint.hidden = true;
  state.localPosition = { lat: BARCELONA[0], lng: BARCELONA[1], accuracy: 18, updatedAt: Date.now() };
  fakePlayers.forEach((player, index) => {
    const angle = player.angle;
    const distance = 320 + index * 190;
    state.players[player.id].lat = BARCELONA[0] + Math.cos(angle) * distance / 111320;
    state.players[player.id].lng = BARCELONA[1] + Math.sin(angle) * distance / (111320 * Math.cos(BARCELONA[0] * Math.PI / 180));
    state.players[player.id].accuracy = 8 + index * 7;
  });
  renderLobby();
  renderBoundary();
  renderPlayers();
  refreshGameState();

  let step = 0;
  state.demoMotionId = setInterval(() => {
    step += 1;
    fakePlayers.forEach((player, index) => {
      const live = state.players[player.id];
      if (live.caught) return;
      const angle = player.angle + step * (.006 + index * .0007);
      const distance = 320 + index * 190 + Math.sin(step / 13 + index) * 110;
      live.lat = BARCELONA[0] + Math.cos(angle) * distance / 111320;
      live.lng = BARCELONA[1] + Math.sin(angle) * distance / (111320 * Math.cos(BARCELONA[0] * Math.PI / 180));
      live.accuracy = 8 + (index * 7);
      live.updatedAt = Date.now();
      recordTrailPoint(player.id, live);
    });
    if (!state.players[id].caught) {
      state.localPosition.lat = BARCELONA[0] + Math.sin(step / 18) * 80 / 111320;
      state.localPosition.lng = BARCELONA[1] + Math.cos(step / 18) * 90 / (111320 * Math.cos(BARCELONA[0] * Math.PI / 180));
      recordTrailPoint(id, state.localPosition);
    }
    renderPlayers();
  }, 1400);

  const demoPing = () => {
    const now = serverNow();
    if (state.currentPhase !== "active" || now + 3000 < state.room.game.nextPingAt) return;
    const startedAt = Math.max(state.room.game.nextPingAt, now + 500);
    state.pingWindow = {
      startedAt,
      endsAt: startedAt + Math.max(5, Number(state.room.settings.pingRevealSec) || 5) * 1000,
      pingId: `${state.room.game.startedAt}-${startedAt}`
    };
    state.room.game.nextPingAt = startedAt + state.room.game.pingIntervalMs;
    notifyPing(state.pingWindow);
    renderPlayers();
  };
  state.demoPingTick = demoPing;
}

function startDemo() {
  const name = playerName() || "PLAYER";
  state.playerName = name;
  state.roomCode = "DEMO";
  state.playerId = "demo-you";
  state.isHost = true;
  state.demo = true;
  ui.roomCode.textContent = "DEMO";
  ui.landing.hidden = true;
  ui.game.hidden = false;
  initializeMap();
  setupDemo();
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = setInterval(() => {
    timerTick();
    if (state.demoPingTick) state.demoPingTick();
  }, 200);
}

ui.create.addEventListener("click", () => {
  primeAudio();
  if (ui.demo.checked) return startDemo();
  createRoom();
});
ui.join.addEventListener("click", () => {
  primeAudio();
  if (ui.demo.checked) return startDemo();
  joinRoom();
});
ui.name.addEventListener("keydown", (event) => {
  if (event.key === "Enter") ui.create.click();
});
ui.joinCode.addEventListener("input", () => { ui.joinCode.value = ui.joinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4); });
ui.joinCode.addEventListener("keydown", (event) => { if (event.key === "Enter") ui.join.click(); });
ui.start.addEventListener("click", () => {
  primeAudio();
  startGame();
});
ui.radius.addEventListener("input", updateRadiusLabel);
ui.pingReveal.addEventListener("change", savePingRevealSetting);
ui.catchAction.addEventListener("click", handleCatchAction);
ui.demoEndGame.addEventListener("click", endDemoGame);
ui.runnerCodeCancel.addEventListener("click", cancelRunnerCode);
ui.hunterCatchCancel.addEventListener("click", closeHunterCatch);
ui.confirmCatch.addEventListener("click", confirmCatch);
ui.hunterCatchCode.addEventListener("input", () => updateCatchInput(ui.hunterCatchCode.value));
ui.hunterCatchCode.addEventListener("keydown", (event) => {
  if (event.key === "Enter") confirmCatch();
});
$("catch-keypad").addEventListener("click", (event) => {
  const button = event.target.closest("[data-key]");
  if (button) useKeypadKey(button.dataset.key);
});
$("demo-catch-code").addEventListener("click", () => {
  if (!state.demoCatchTarget) return;
  const code = state.players[state.demoCatchTarget]?.catchCode;
  if (code) updateCatchInput(code);
});
$("squad-toggle").addEventListener("click", () => {
  state.squadVisible = !state.squadVisible;
  renderLobby();
});
ui.replayPlay.addEventListener("click", toggleReplayPlayback);
ui.replaySlider.addEventListener("input", () => scrubReplay(ui.replaySlider.value));
ui.replayMyRoute.addEventListener("click", () => setReplayView("mine"));
ui.replayAllPlayers.addEventListener("click", () => setReplayView("all"));
document.querySelectorAll(".replay-speed").forEach((button) => {
  button.addEventListener("click", () => {
    state.replaySpeed = Number(button.dataset.speed);
    document.querySelectorAll(".replay-speed").forEach((speedButton) => {
      speedButton.classList.toggle("active", speedButton === button);
    });
    renderReplayFrame();
  });
});
ui.pocket.addEventListener("click", () => setPocketMode(true));
$("pocket-exit").addEventListener("click", () => setPocketMode(false));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") requestWakeLock();
});

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js")
    .catch((error) => console.warn("Service worker registration failed:", error));
}

state.timerId = setInterval(timerTick, 200);
registerServiceWorker();
resumeSavedSession();
