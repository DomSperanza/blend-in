// Blend In game rules, with no I/O. The server owns rooms; this module creates
// them, applies player actions, and builds each player's private view.
//
// A round: everyone sees a topic card. Everyone except the Imposter also sees
// the secret word. Two ways to play:
//
//   typed: players type one clue each in turn, then vote in the app. If the
//          Imposter is caught, they get one guess at the word.
//   live:  for playing in person. Everyone checks their word privately and
//          taps "got it"; once all have, the app announces who goes first and
//          the rest happens out loud. The host reveals the Imposter at the end
//          and can record who won.
//
// Scoring:
//   Imposter not caught (or a tied vote)  -> Imposter +2
//   Caught, but guesses the word          -> Imposter +1
//   Caught and guesses wrong              -> everyone else +1

import { CARDS, THEME_BY_ID } from "./cards.mjs";

export const LIMITS = {
  name: 20,
  clue: 30,
  topic: 30,
  word: 24,
  minWords: 8,
  maxWords: 16,
  minPlayers: 3,
  maxPlayers: 12,
  customCards: 30,
};

// Player colours: Riso ink colours (fluorescent pink, teal, blue, flo-orange,
// green, yellow, burgundy, aqua, medium blue, bright gold, bright red, black).
const COLORS = ["#ff48b0", "#00838a", "#0078bf", "#ff7477", "#00a95c", "#ffe800",
  "#914e72", "#5ec8e5", "#3255a4", "#bb8b41", "#ff665e", "#1d1d1b"];

export class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => { throw new GameError(status, message); };

function clean(value, max, what) {
  const s = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!s) fail(400, `${what} is required`);
  if (s.length > max) fail(400, `${what} must be ${max} characters or fewer`);
  return s;
}

function shuffle(list, rand) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---- rooms and players -------------------------------------------------------

export function createRoom({ code, hostName, now, newId }) {
  const room = {
    code,
    createdAt: now,
    updatedAt: now,
    hostId: null,
    players: [],
    settings: { themes: [...THEME_BY_ID.keys()], useCustom: true, clueMode: "typed" },
    customCards: [],
    recentCards: [],
    lastImposterId: null,
    roundsPlayed: 0,
    round: null,
  };
  const player = addPlayer(room, hostName, { now, newId, isConnected: () => false }).player;
  room.hostId = player.id;
  return { room, player };
}

// Joining with a name already in the room rejoins as that player (e.g. after
// switching phones), unless that player is connected right now.
export function addPlayer(room, rawName, { now, newId, isConnected }) {
  const name = clean(rawName, LIMITS.name, "Your name");
  const existing = room.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (existing) {
    if (isConnected(existing.id)) fail(409, `Someone is already playing as ${existing.name}. Pick another name.`);
    return { player: existing, isNew: false };
  }
  if (room.round && room.round.phase !== "reveal") fail(409, "A round is in progress. Try again when it ends.");
  if (room.players.length >= LIMITS.maxPlayers) fail(409, "This room is full");
  const used = new Set(room.players.map((p) => p.color));
  const player = {
    id: newId(),
    token: newId(),
    name,
    color: COLORS.find((c) => !used.has(c)) || COLORS[room.players.length % COLORS.length],
    joinedAt: now,
    score: 0,
  };
  room.players.push(player);
  room.updatedAt = now;
  return { player, isNew: true };
}

// The original host runs the room while connected; otherwise the
// longest-standing connected player does, so a room never gets stuck.
export function effectiveHostId(room, isConnected) {
  if (isConnected(room.hostId)) return room.hostId;
  return room.players.find((p) => isConnected(p.id))?.id ?? room.hostId;
}

// ---- cards ---------------------------------------------------------------------

export function validateCard(raw) {
  const topic = clean(raw?.topic, LIMITS.topic, "Topic");
  const list = Array.isArray(raw?.words) ? raw.words : String(raw?.words || "").split(/[\n,]/);
  const words = [];
  for (const w of list) {
    const s = typeof w === "string" ? w.replace(/\s+/g, " ").trim() : "";
    if (!s) continue;
    if (s.length > LIMITS.word) fail(400, `"${s.slice(0, 20)}…" is too long (max ${LIMITS.word} characters)`);
    if (words.some((x) => x.toLowerCase() === s.toLowerCase())) fail(400, `"${s}" is on the card twice`);
    words.push(s);
  }
  if (words.length < LIMITS.minWords) fail(400, `A card needs at least ${LIMITS.minWords} words (it has ${words.length})`);
  if (words.length > LIMITS.maxWords) fail(400, `A card can have at most ${LIMITS.maxWords} words`);
  return { topic, words };
}

function cardPool(room) {
  const pool = [];
  for (const [key, card] of CARDS) if (room.settings.themes.includes(card.themeId)) pool.push({ key, ...card });
  if (room.settings.useCustom) for (const c of room.customCards) pool.push({ key: `custom/${c.id}`, topic: c.topic, words: c.words });
  return pool;
}

function findCard(room, key) {
  if (key.startsWith("custom/")) {
    const c = room.customCards.find((x) => `custom/${x.id}` === key);
    return c ? { key, topic: c.topic, words: c.words } : null;
  }
  const c = CARDS.get(key);
  return c ? { key, ...c } : null;
}

function pickCard(room, rand, chosenKey) {
  if (chosenKey) {
    // The host picked a specific card (any theme, or a custom card).
    const card = findCard(room, String(chosenKey));
    if (!card) fail(404, "That card doesn't exist");
    room.recentCards = [card.key, ...room.recentCards.filter((k) => k !== card.key)].slice(0, 20);
    return card;
  }
  const pool = cardPool(room);
  if (!pool.length) fail(400, "Pick at least one theme or add a custom card");
  // Avoid repeating recent cards while there are others to choose from.
  const fresh = pool.filter((c) => !room.recentCards.includes(c.key));
  const choices = fresh.length ? fresh : pool;
  const card = choices[Math.floor(rand() * choices.length)];
  room.recentCards = [card.key, ...room.recentCards.filter((k) => k !== card.key)].slice(0, Math.max(0, Math.floor(pool.length / 2)));
  return card;
}

// ---- rounds ------------------------------------------------------------------------

function startRound(room, { rand, now, cardKey }) {
  const participants = room.players.map((p) => p.id);
  if (participants.length < LIMITS.minPlayers) fail(400, `Need at least ${LIMITS.minPlayers} players to start`);
  const card = pickCard(room, rand, cardKey);
  // Don't make the same person the Imposter twice in a row.
  const candidates = participants.filter((id) => id !== room.lastImposterId);
  const imposterId = candidates[Math.floor(rand() * candidates.length)];
  room.lastImposterId = imposterId;
  const mode = room.settings.clueMode === "live" ? "live" : "typed";
  room.round = {
    mode,
    number: room.roundsPlayed + 1,
    cardKey: card.key,
    topic: card.topic,
    words: card.words,
    secretIndex: Math.floor(rand() * card.words.length),
    imposterId,
    participants,
    order: shuffle(participants, rand),
    turn: 0,
    clues: {},
    votes: {},
    acks: {},        // who has checked their secret word
    talking: false,  // live mode: first player announced
    phase: mode === "live" ? "live" : "clues",
    accusedId: null,
    guessIndex: null,
    outcome: null,
    startedAt: now,
  };
}

function advanceTurn(round) {
  round.turn += 1;
  if (round.turn >= round.order.length) round.phase = "vote";
}

function finishVoting(room) {
  const r = room.round;
  const tally = {};
  for (const target of Object.values(r.votes)) tally[target] = (tally[target] || 0) + 1;
  const top = Math.max(0, ...Object.values(tally));
  const leaders = Object.keys(tally).filter((id) => tally[id] === top);
  r.accusedId = top > 0 && leaders.length === 1 ? leaders[0] : null; // a tie accuses nobody
  if (r.accusedId === r.imposterId) {
    r.phase = "guess";
  } else {
    r.outcome = r.accusedId ? "wrong-person" : "tie";
    score(room);
  }
}

function awardPoints(room) {
  const r = room.round;
  const imposter = room.players.find((p) => p.id === r.imposterId);
  if (r.outcome === "wrong-person" || r.outcome === "tie" || r.outcome === "escaped") {
    if (imposter) imposter.score += 2;
  } else if (r.outcome === "caught-guessed") {
    if (imposter) imposter.score += 1;
  } else if (r.outcome === "caught") {
    for (const p of room.players) if (p.id !== r.imposterId) p.score += 1;
  }
}

function score(room) {
  awardPoints(room);
  room.round.phase = "reveal";
  room.roundsPlayed += 1;
}

const LIVE_OUTCOMES = ["caught", "caught-guessed", "escaped"];

// ---- actions -------------------------------------------------------------------------

export function applyAction(room, playerId, action, { rand = Math.random, now = Date.now(), newId, isConnected }) {
  const me = room.players.find((p) => p.id === playerId);
  if (!me) fail(403, "Join this room first");
  const isHost = effectiveHostId(room, isConnected) === playerId;
  const needHost = () => { if (!isHost) fail(403, "Only the host can do that"); };
  const r = room.round;
  const inLobby = !r || r.phase === "reveal";
  const type = action?.type;

  switch (type) {
    case "settings": {
      needHost();
      if (!inLobby) fail(409, "Settings can only change between rounds");
      const s = { ...room.settings };
      if (Array.isArray(action.themes)) s.themes = action.themes.filter((id) => THEME_BY_ID.has(id));
      if (typeof action.useCustom === "boolean") s.useCustom = action.useCustom;
      if (action.clueMode === "typed" || action.clueMode === "live") s.clueMode = action.clueMode;
      room.settings = s;
      break;
    }
    case "addCard": {
      if (!inLobby) fail(409, "Add cards between rounds");
      if (room.customCards.length >= LIMITS.customCards) fail(409, "This room has the most custom cards it can hold");
      const card = validateCard(action.card);
      room.customCards.push({ id: newId(), ...card, by: me.name });
      break;
    }
    case "removeCard": {
      if (!inLobby) fail(409, "Remove cards between rounds");
      const c = room.customCards.find((x) => x.id === action.cardId);
      if (!c) fail(404, "That card is already gone");
      if (!isHost && c.by !== me.name) fail(403, "Only the host or the card's maker can remove it");
      room.customCards = room.customCards.filter((x) => x.id !== c.id);
      break;
    }
    case "start": {
      needHost();
      if (!inLobby) fail(409, "A round is already in progress");
      startRound(room, { rand, now, cardKey: action.cardKey });
      break;
    }
    case "clue": {
      if (r?.phase !== "clues") fail(409, "It's not time for clues");
      if (r.mode === "live") fail(409, "This is a live round: say your clue out loud");
      if (r.order[r.turn] !== playerId) fail(409, "It's not your turn");
      r.clues[playerId] = clean(action.text, LIMITS.clue, "Your clue");
      advanceTurn(r);
      break;
    }
    case "ack": { // "I've seen my word" (both modes)
      if (!r || r.phase === "reveal") fail(409, "No round in progress");
      r.acks[playerId] = true;
      if (r.mode === "live" && r.participants.every((id) => r.acks[id])) r.talking = true;
      break;
    }
    case "startTalking": { // live: host announces the first player without waiting
      needHost();
      if (r?.phase !== "live") fail(409, "Not a live round");
      r.talking = true;
      break;
    }
    case "reveal": { // live: host reveals the Imposter and the word
      needHost();
      if (r?.phase !== "live") fail(409, "Not a live round");
      r.talking = true;
      r.phase = "reveal";
      room.roundsPlayed += 1;
      break;
    }
    case "scoreLive": { // live: host records who won (optional, once)
      needHost();
      if (r?.phase !== "reveal" || r.mode !== "live") fail(409, "Nothing to score");
      if (r.outcome) fail(409, "This round has already been scored");
      if (!LIVE_OUTCOMES.includes(action.outcome)) fail(400, "Pick who won");
      r.outcome = action.outcome;
      awardPoints(room);
      break;
    }
    case "skip": { // host moves past someone who's away
      needHost();
      if (r?.phase !== "clues") fail(409, "It's not time for clues");
      r.clues[r.order[r.turn]] = null;
      advanceTurn(r);
      break;
    }
    case "vote": {
      if (r?.phase !== "vote") fail(409, "It's not time to vote");
      if (!r.participants.includes(action.targetId)) fail(400, "Vote for someone in this round");
      if (action.targetId === playerId) fail(400, "You can't vote for yourself");
      r.votes[playerId] = action.targetId;
      if (r.participants.every((id) => r.votes[id])) finishVoting(room);
      break;
    }
    case "endVoting": { // host closes voting when someone has wandered off
      needHost();
      if (r?.phase !== "vote") fail(409, "It's not time to vote");
      if (!Object.keys(r.votes).length) fail(409, "Nobody has voted yet");
      finishVoting(room);
      break;
    }
    case "guess": {
      if (r?.phase !== "guess") fail(409, "It's not time to guess");
      if (playerId !== r.imposterId) fail(403, "Only the Imposter guesses");
      const i = Number(action.index);
      if (!Number.isInteger(i) || i < 0 || i >= r.words.length) fail(400, "Pick a word from the card");
      r.guessIndex = i;
      r.outcome = i === r.secretIndex ? "caught-guessed" : "caught";
      score(room);
      break;
    }
    case "lobby": { // back to the lobby; abandoning a round mid-way scores nothing
      needHost();
      room.round = null;
      break;
    }
    case "kick": {
      needHost();
      if (!inLobby) fail(409, "Remove players between rounds");
      if (action.playerId === playerId) fail(400, "You can't remove yourself");
      if (!room.players.some((p) => p.id === action.playerId)) fail(404, "That player already left");
      room.players = room.players.filter((p) => p.id !== action.playerId);
      break;
    }
    case "resetScores": {
      needHost();
      if (!inLobby) fail(409, "Reset scores between rounds");
      for (const p of room.players) p.score = 0;
      room.roundsPlayed = 0;
      break;
    }
    default:
      fail(400, "Unknown action");
  }
  room.updatedAt = now;
}

// ---- what each player may see ----------------------------------------------------------

export function viewFor(room, playerId, { isConnected }) {
  const hostId = effectiveHostId(room, isConnected);
  const r = room.round;
  const view = {
    code: room.code,
    you: { id: playerId, isHost: hostId === playerId },
    hostId,
    players: room.players.map((p) => ({ id: p.id, name: p.name, color: p.color, score: p.score, connected: isConnected(p.id) })),
    settings: room.settings,
    customCards: room.customCards,
    roundsPlayed: room.roundsPlayed,
    phase: r ? r.phase : "lobby",
    round: null,
  };
  if (!r) return view;

  const isImposter = r.imposterId === playerId;
  const revealed = r.phase === "reveal";
  const live = r.mode === "live";
  view.round = {
    mode: r.mode || "typed",
    number: r.number,
    topic: r.topic,
    words: r.words,
    participants: r.participants,
    order: r.order,
    turnPlayerId: r.phase === "clues" ? r.order[r.turn] : null,
    ackedIds: Object.keys(r.acks || {}),
    // Live: who starts, announced once everyone has checked their word.
    firstPlayerId: live && (r.talking || revealed) ? r.order[0] : null,
    clues: r.order.filter((id) => id in r.clues).map((id) => ({ playerId: id, text: r.clues[id] })),
    votedIds: Object.keys(r.votes),
    yourVote: r.votes[playerId] ?? null,
    you: {
      acked: Boolean(r.acks?.[playerId]),
      isImposter,
      // The Imposter only sees the word at the reveal. (New players can't join
      // mid-round, so an Imposter can't peek from a second phone either.)
      secretWord: revealed || !isImposter ? r.words[r.secretIndex] : null,
    },
    accusedId: r.phase === "guess" || revealed ? r.accusedId : null,
    imposterId: r.phase === "guess" || revealed ? r.imposterId : null,
  };
  if (revealed) {
    view.round.votes = r.votes;
    view.round.secretIndex = r.secretIndex;
    view.round.guessIndex = r.guessIndex;
    view.round.outcome = r.outcome;
  }
  return view;
}
