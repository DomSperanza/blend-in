import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoom, addPlayer, applyAction, viewFor, validateCard, effectiveHostId } from "../game.mjs";
import { CARDS } from "../cards.mjs";

// Deterministic helpers
let seq = 0;
const newId = () => `id${++seq}`;
function seeded(seed = 42) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}
const allOnline = () => true;

function setup(names = ["Dom", "Alex", "Sam", "Jo"], rand = seeded()) {
  const { room, player: host } = createRoom({ code: "ABCDE", hostName: names[0], now: 1, newId });
  const players = [host];
  for (const n of names.slice(1)) players.push(addPlayer(room, n, { now: 1, newId, isConnected: () => false }).player);
  const ctx = { rand, now: 2, newId, isConnected: allOnline };
  const act = (p, action) => applyAction(room, p.id, action, ctx);
  return { room, host, players, act, ctx };
}

function playClues(room, players, act) {
  for (const id of [...room.round.order]) act(players.find((p) => p.id === id), { type: "clue", text: `clue-${id}` });
}

test("rejoining with the same name works only when that player is offline", () => {
  const { room, players } = setup();
  const again = addPlayer(room, "alex", { now: 3, newId, isConnected: () => false });
  assert.equal(again.isNew, false);
  assert.equal(again.player.id, players[1].id);
  assert.throws(() => addPlayer(room, "ALEX", { now: 3, newId, isConnected: () => true }), /already playing as Alex/);
});

test("new players can't join mid-round, but can between rounds", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "start" });
  assert.throws(() => addPlayer(room, "Late", { now: 3, newId, isConnected: allOnline }), /round is in progress/);
  assert.equal(addPlayer(room, "Alex", { now: 3, newId, isConnected: () => false }).isNew, false, "existing players can rejoin");
  playClues(room, players, act);
  const blender = room.round.blenderId;
  for (const p of players) act(p, { type: "vote", targetId: p.id === players[0].id ? players[1].id : players[0].id });
  if (room.round.phase === "guess") act(players.find((p) => p.id === blender), { type: "guess", index: 0 });
  assert.equal(room.round.phase, "reveal");
  assert.equal(addPlayer(room, "Late", { now: 4, newId, isConnected: allOnline }).isNew, true);
});

test("a round needs 3 players and a card source", () => {
  const two = setup(["Dom", "Alex"]);
  assert.throws(() => two.act(two.host, { type: "start" }), /at least 3 players/);
  const { host, act } = setup();
  act(host, { type: "settings", themes: [], useCustom: false });
  assert.throws(() => act(host, { type: "start" }), /Pick at least one theme/);
});

test("only the host starts rounds and changes settings; another player takes over if the host is offline", () => {
  const { room, host, players, act, ctx } = setup();
  assert.throws(() => act(players[1], { type: "start" }), /Only the host/);
  assert.throws(() => act(players[1], { type: "settings", clueMode: "spoken" }), /Only the host/);
  const hostOffline = (id) => id !== host.id;
  assert.equal(effectiveHostId(room, hostOffline), players[1].id);
  applyAction(room, players[1].id, { type: "start" }, { ...ctx, isConnected: hostOffline });
  assert.equal(room.round.phase, "clues");
});

test("privacy: the Blender never sees the word; nobody sees who the Blender is until it matters", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "start" });
  const r = room.round;
  const word = r.words[r.secretIndex];
  for (const p of players) {
    const v = viewFor(room, p.id, { isConnected: allOnline });
    const json = JSON.stringify(v);
    assert.equal(v.round.blenderId, null, "Blender identity hidden during clues");
    assert.equal(v.round.secretIndex, undefined);
    assert.ok(!json.includes('"token"'), "no player's secret token is ever sent");
    if (p.id === r.blenderId) {
      assert.equal(v.round.you.isBlender, true);
      assert.equal(v.round.you.secretWord, null);
    } else {
      assert.equal(v.round.you.isBlender, false);
      assert.equal(v.round.you.secretWord, word);
    }
  }
});

test("clues go in the shuffled order, one per player, then voting starts", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "start" });
  const order = room.round.order;
  assert.deepEqual([...order].sort(), players.map((p) => p.id).sort(), "everyone is in the order once");
  const notFirst = players.find((p) => p.id !== order[0]);
  assert.throws(() => act(notFirst, { type: "clue", text: "hi" }), /not your turn/);
  playClues(room, players, act);
  assert.equal(room.round.phase, "vote");
  assert.equal(Object.keys(room.round.clues).length, players.length);
});

test("first player is random: different seeds give different starters", () => {
  const starters = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const { room, host, act } = setup(undefined, seeded(seed));
    act(host, { type: "start" });
    starters.add(room.round.order[0]);
  }
  assert.ok(starters.size >= 3, `only ${starters.size} different first players in 20 rounds`);
});

test("the Blender is never the same person twice in a row", () => {
  const { room, host, players, act } = setup(undefined, seeded(7));
  let last = null;
  for (let i = 0; i < 15; i++) {
    act(host, { type: "start" });
    assert.notEqual(room.round.blenderId, last);
    last = room.round.blenderId;
    act(host, { type: "lobby" });
  }
});

function roundTo(phaseVotes, { guessRight } = {}) {
  const ctx = setup(undefined, seeded(3));
  const { room, host, players, act } = ctx;
  act(host, { type: "start" });
  playClues(room, players, act);
  const blender = players.find((p) => p.id === room.round.blenderId);
  const others = players.filter((p) => p !== blender);
  phaseVotes({ room, players, blender, others, act });
  if (room.round.phase === "guess") {
    const r = room.round;
    act(blender, { type: "guess", index: guessRight ? r.secretIndex : (r.secretIndex + 1) % r.words.length });
  }
  return { ...ctx, blender, others };
}

test("scoring: caught and wrong guess -> everyone else +1", () => {
  const { room, blender, others } = roundTo(({ blender, others, act }) => {
    for (const p of others) act(p, { type: "vote", targetId: blender.id });
    act(blender, { type: "vote", targetId: others[0].id });
  });
  assert.equal(room.round.outcome, "caught");
  assert.equal(blender.score, 0);
  for (const p of others) assert.equal(p.score, 1);
});

test("scoring: caught but guesses the word -> Blender +1", () => {
  const { room, blender, others } = roundTo(({ blender, others, act }) => {
    for (const p of others) act(p, { type: "vote", targetId: blender.id });
    act(blender, { type: "vote", targetId: others[0].id });
  }, { guessRight: true });
  assert.equal(room.round.outcome, "caught-guessed");
  assert.equal(blender.score, 1);
  for (const p of others) assert.equal(p.score, 0);
});

test("scoring: wrong person accused -> Blender +2, no guess needed", () => {
  const { room, blender, others } = roundTo(({ blender, others, act }) => {
    for (const p of [blender, ...others.slice(1)]) act(p, { type: "vote", targetId: others[0].id });
    act(others[0], { type: "vote", targetId: others[1].id });
  });
  assert.equal(room.round.outcome, "wrong-person");
  assert.equal(room.round.guessIndex, null);
  assert.equal(blender.score, 2);
});

test("scoring: a tied vote lets the Blender escape (+2)", () => {
  const { room, host, players, act } = setup(undefined, seeded(11));
  act(host, { type: "start" });
  playClues(room, players, act);
  const blender = players.find((p) => p.id === room.round.blenderId);
  const others = players.filter((p) => p !== blender);
  act(others[0], { type: "vote", targetId: blender.id });
  act(blender, { type: "vote", targetId: others[0].id });
  act(host, { type: "endVoting" });
  assert.equal(room.round.outcome, "tie");
  assert.equal(blender.score, 2);
});

test("voting rules: no self-votes, can change your vote, reveal shows all votes", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "start" });
  playClues(room, players, act);
  assert.throws(() => act(players[0], { type: "vote", targetId: players[0].id }), /yourself/);
  act(players[0], { type: "vote", targetId: players[1].id });
  act(players[0], { type: "vote", targetId: players[2].id });
  assert.equal(room.round.votes[players[0].id], players[2].id);
  const v = viewFor(room, players[1].id, { isConnected: allOnline });
  assert.equal(v.round.votes, undefined, "individual votes stay hidden until the reveal");
  assert.deepEqual(v.round.votedIds, [players[0].id]);
});

test("only the Blender guesses, and only in the guess phase", () => {
  const { room, blender, others, act } = (() => {
    const ctx = setup(undefined, seeded(5));
    ctx.act(ctx.host, { type: "start" });
    playClues(ctx.room, ctx.players, ctx.act);
    const blender = ctx.players.find((p) => p.id === ctx.room.round.blenderId);
    const others = ctx.players.filter((p) => p !== blender);
    return { ...ctx, blender, others };
  })();
  assert.throws(() => act(blender, { type: "guess", index: 0 }), /not time to guess/);
  for (const p of others) act(p, { type: "vote", targetId: blender.id });
  act(blender, { type: "vote", targetId: others[0].id });
  assert.equal(room.round.phase, "guess");
  const gv = viewFor(room, others[0].id, { isConnected: allOnline });
  assert.equal(gv.round.blenderId, blender.id, "once caught, everyone sees who it is");
  assert.equal(viewFor(room, blender.id, { isConnected: allOnline }).round.you.secretWord, null, "still no word for the Blender");
  assert.throws(() => act(others[0], { type: "guess", index: 0 }), /Only the Blender/);
});

test("spoken mode: players tap done instead of typing; host can skip", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "settings", clueMode: "spoken" });
  act(host, { type: "start" });
  const first = players.find((p) => p.id === room.round.order[0]);
  assert.throws(() => act(first, { type: "clue", text: "x" }), /spoken/);
  act(first, { type: "done" });
  assert.equal(room.round.turn, 1);
  act(host, { type: "skip" });
  assert.equal(room.round.turn, 2);
});

test("host can start with a specific card, including a custom one", () => {
  const { room, host, players, act } = setup();
  act(host, { type: "start", cardKey: "travel/1" });
  assert.equal(room.round.topic, "Japanese Food");
  act(host, { type: "lobby" });
  act(players[2], { type: "addCard", card: { topic: "Our trip", words: "Tokyo, Kyoto, Osaka, Nara, Hakone, Nikko, Kobe, Sapporo" } });
  const id = room.customCards[0].id;
  act(host, { type: "start", cardKey: `custom/${id}` });
  assert.equal(room.round.topic, "Our trip");
  assert.equal(room.round.words.length, 8);
  act(host, { type: "lobby" });
  assert.throws(() => act(host, { type: "start", cardKey: "nope/9" }), /doesn't exist/);
});

test("random cards come from the selected themes and don't repeat soon", () => {
  const { room, host, act } = setup(undefined, seeded(9));
  act(host, { type: "settings", themes: ["animals"], useCustom: false });
  const seen = [];
  for (let i = 0; i < 4; i++) {
    act(host, { type: "start" });
    assert.ok(room.round.cardKey.startsWith("animals/"));
    seen.push(room.round.cardKey);
    act(host, { type: "lobby" });
  }
  assert.notEqual(seen[0], seen[1]);
  assert.notEqual(seen[1], seen[2]);
});

test("custom cards: validation", () => {
  assert.deepEqual(validateCard({ topic: " Snacks ", words: "a,b,c,d,e,f,g,h" }).words.length, 8);
  assert.throws(() => validateCard({ topic: "Snacks", words: "a,b,c" }), /at least 8/);
  assert.throws(() => validateCard({ topic: "Snacks", words: "a,b,c,d,e,f,g,A" }), /twice/);
  assert.throws(() => validateCard({ topic: "", words: "a,b,c,d,e,f,g,h" }), /Topic is required/);
  assert.throws(() => validateCard({ topic: "x", words: Array.from({ length: 17 }, (_, i) => `w${i}`) }), /at most 16/);
  assert.throws(() => validateCard({ topic: "x", words: ["x".repeat(25), "b", "c", "d", "e", "f", "g", "h"] }), /too long/);
});

test("custom cards: anyone adds in the lobby; only host or maker removes; not during a round", () => {
  const { room, host, players, act } = setup();
  act(players[1], { type: "addCard", card: { topic: "Mine", words: "a,b,c,d,e,f,g,h" } });
  const id = room.customCards[0].id;
  assert.equal(room.customCards[0].by, "Alex");
  assert.throws(() => act(players[2], { type: "removeCard", cardId: id }), /host or the card's maker/);
  act(host, { type: "start" });
  assert.throws(() => act(players[1], { type: "addCard", card: { topic: "Late", words: "a,b,c,d,e,f,g,h" } }), /between rounds/);
  act(host, { type: "lobby" });
  act(players[1], { type: "removeCard", cardId: id });
  assert.equal(room.customCards.length, 0);
});

test("every built-in card has 16 distinct words", () => {
  for (const [key, c] of CARDS) {
    assert.equal(c.words.length, 16, key);
    assert.equal(new Set(c.words.map((w) => w.toLowerCase())).size, 16, key);
  }
});
