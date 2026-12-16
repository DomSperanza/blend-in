import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openStore, createApp, upgradeRoom } from "../server.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blend-in-test-"));
const dbFile = path.join(dir, "test.db");
let server, base, app, store;

async function boot() {
  store = openStore(dbFile);
  app = createApp({ store });
  server = http.createServer(app.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
}
async function shutdown() {
  app.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  store.close();
}
before(boot);
after(async () => {
  await shutdown();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function call(method, p, body, headers = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

// Opens a player's live stream and collects the views it receives.
function listen(code, token) {
  const ac = new AbortController();
  const views = [];
  const ready = fetch(`${base}/api/rooms/${code}/events?token=${encodeURIComponent(token)}`, { signal: ac.signal }).then(async (res) => {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (chunk.startsWith("data: ")) views.push(JSON.parse(chunk.slice(6)));
        }
      }
    } catch { /* aborted */ }
  });
  return { views, last: () => views[views.length - 1], close: () => { ac.abort(); return ready; } };
}
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

async function roomWith(names) {
  const { data: host } = await call("POST", "/api/rooms", { name: names[0] });
  const players = [{ name: names[0], ...host }];
  for (const n of names.slice(1)) {
    const { status, data } = await call("POST", `/api/rooms/${host.code}/join`, { name: n });
    assert.equal(status, 201);
    players.push({ name: n, ...data });
  }
  return { code: host.code, players };
}

test("decks list themes and cards without giving away words", async () => {
  const { status, data } = await call("GET", "/api/decks");
  assert.equal(status, 200);
  assert.equal(data.themes.length, 9);
  assert.ok(data.themes.every((t) => t.cards.length && t.cards.every((c) => c.key && c.topic && !c.words)));
});

test("create, look up and join a room; bad codes are 404", async () => {
  const { code, players } = await roomWith(["Dom", "Alex"]);
  assert.match(code, /^[A-HJKMNP-Z2-9]{5}$/);
  const info = await call("GET", `/api/rooms/${code.toLowerCase()}`);
  assert.deepEqual([info.status, info.data.hostName, info.data.players], [200, "Dom", 2]);
  assert.equal((await call("GET", "/api/rooms/ZZZZZ")).status, 404);
  // Rejoin with a saved token returns the same player.
  const again = await call("POST", `/api/rooms/${code}/join`, { token: players[1].token });
  assert.equal(again.data.playerId, players[1].playerId);
});

test("a connected player's name can't be taken from another phone", async () => {
  const { code, players } = await roomWith(["Dom", "Alex", "Sam"]);
  const alex = listen(code, players[1].token);
  await settle();
  const steal = await call("POST", `/api/rooms/${code}/join`, { name: "Alex" });
  assert.equal(steal.status, 409);
  await alex.close();
  await settle();
  const rejoin = await call("POST", `/api/rooms/${code}/join`, { name: "Alex" });
  assert.equal(rejoin.data.playerId, players[1].playerId, "once Alex is offline, the name rejoins as Alex");
});

test("each live stream is private: only non-Imposters receive the word", async () => {
  const { code, players } = await roomWith(["Dom", "Alex", "Sam", "Jo"]);
  const streams = players.map((p) => listen(code, p.token));
  await settle();
  assert.ok(streams.every((s) => s.last()?.phase === "lobby"));
  assert.ok(streams[0].last().players.every((p) => p.connected), "everyone shows as connected");
  assert.equal((await call("POST", `/api/rooms/${code}/actions`, { token: players[0].token, type: "start" })).status, 200);
  await settle();
  const views = streams.map((s) => s.last());
  const imposters = views.filter((v) => v.round.you.isImposter);
  assert.equal(imposters.length, 1, "exactly one Imposter");
  const word = views.find((v) => !v.round.you.isImposter).round.you.secretWord;
  for (const v of views) {
    const raw = JSON.stringify(v);
    assert.equal(v.round.imposterId, null);
    assert.ok(!raw.includes('"token"'), "tokens never leak");
    if (v.round.you.isImposter) assert.equal(v.round.you.secretWord, null);
    else assert.equal(v.round.you.secretWord, word);
  }
  await Promise.all(streams.map((s) => s.close()));
});

test("actions need a valid token; game errors come back as messages", async () => {
  const { code, players } = await roomWith(["Dom", "Alex", "Sam"]);
  assert.equal((await call("POST", `/api/rooms/${code}/actions`, { token: "nope", type: "start" })).status, 403);
  const notHost = await call("POST", `/api/rooms/${code}/actions`, { token: players[1].token, type: "start" });
  assert.equal(notHost.status, 403);
  assert.match(notHost.data.error, /Only the host/);
  const badCard = await call("POST", `/api/rooms/${code}/actions`, { token: players[1].token, type: "addCard", card: { topic: "x", words: "a,b" } });
  assert.equal(badCard.status, 400);
  assert.match(badCard.data.error, /at least 8/);
  assert.equal((await call("GET", `/api/rooms/${code}/events?token=nope`)).status, 403);
});

test("games survive a server restart (rooms are saved)", async () => {
  const { code, players } = await roomWith(["Dom", "Alex", "Sam"]);
  await call("POST", `/api/rooms/${code}/actions`, { token: players[0].token, type: "start" });
  await shutdown();
  await boot();
  const s = listen(code, players[2].token);
  await settle();
  assert.equal(s.last().phase, "clues", "the round is still in progress after a restart");
  assert.equal(s.last().players.length, 3);
  await s.close();
});

test("new rooms are rate limited per IP", async () => {
  for (let i = 0; i < 30; i++) {
    assert.equal((await call("POST", "/api/rooms", { name: "x" }, { "cf-connecting-ip": "203.0.113.9" })).status, 201);
  }
  assert.equal((await call("POST", "/api/rooms", { name: "x" }, { "cf-connecting-ip": "203.0.113.9" })).status, 429);
});

test("pages and static files are served; paths outside public/ are not", async () => {
  assert.match(await (await fetch(base + "/")).text(), /Blend In/);
  assert.match(await (await fetch(base + "/r/ABCDE")).text(), /room\.js/);
  assert.equal((await fetch(base + "/cards.js")).headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal((await fetch(base + "/../server.mjs")).status, 404);
  assert.equal((await fetch(base + "/%2e%2e/game.mjs")).status, 404);
  assert.equal((await fetch(base + "/%E0%A4%A")).status, 404);
  assert.equal((await fetch(base + "/healthz")).status, 200);
});

test("rooms saved before the rename (Blender, spoken) still load", () => {
  const old = {
    code: "OLDIE", lastBlenderId: "p1", settings: { themes: [], useCustom: true, clueMode: "spoken" },
    round: { blenderId: "p1", phase: "clues", acks: undefined },
  };
  const r = upgradeRoom(old);
  assert.equal(r.lastImposterId, "p1");
  assert.equal(r.round.imposterId, "p1");
  assert.ok(!("blenderId" in r.round) && !("lastBlenderId" in r));
  assert.equal(r.settings.clueMode, "live");
  assert.equal(r.round.mode, "typed", "a round already in progress keeps playing as typed");
  assert.deepEqual(r.round.acks, {});
});
