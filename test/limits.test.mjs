import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { openStore, createApp } from "../server.mjs";

// A separate server with tiny limits and a controllable clock.
async function boot(limits) {
  let clock = 1_000_000;
  const store = openStore(":memory:");
  const app = createApp({ store, now: () => clock, limits });
  const server = http.createServer(app.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body, ip = "198.51.100.1") => {
    const res = await fetch(base + p, { method, headers: { "Content-Type": "application/json", "cf-connecting-ip": ip }, body: body && JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  const open = async (code, token, ip = "198.51.100.1") => {
    const ac = new AbortController();
    const res = await fetch(`${base}/api/rooms/${code}/events?token=${token}`, { headers: { "cf-connecting-ip": ip }, signal: ac.signal });
    const body = res.status === 200 ? null : await res.json();
    return { status: res.status, error: body?.error, close: () => ac.abort() };
  };
  return {
    call, open, app,
    advance: (ms) => { clock += ms; },
    stop: async () => { app.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); store.close(); },
  };
}
const settle = () => new Promise((r) => setTimeout(r, 50));

test("room ceiling: a full server clears the oldest abandoned room, never an active one", async () => {
  const s = await boot({ maxRooms: 2, maxStreams: 100, maxStreamsPerIp: 100 });
  const a = (await s.call("POST", "/api/rooms", { name: "A" })).data;
  s.advance(1000);
  const b = (await s.call("POST", "/api/rooms", { name: "B" })).data;
  const keepB = await s.open(b.code, b.token); // someone is still in room B
  await settle();

  // Full, and room A is only seconds old: refuse rather than break a game.
  const refused = await s.call("POST", "/api/rooms", { name: "C" });
  assert.equal(refused.status, 503);
  assert.match(refused.data.error, /very busy/);

  // An hour later A is abandoned: it makes way. B has someone connected: kept.
  s.advance(3_700_000);
  const c = await s.call("POST", "/api/rooms", { name: "C" });
  assert.equal(c.status, 201);
  assert.equal((await s.call("GET", `/api/rooms/${a.code}`)).status, 404, "abandoned room A was cleared");
  assert.equal((await s.call("GET", `/api/rooms/${b.code}`)).status, 200, "active room B was kept");
  keepB.close();
  await s.stop();
});

test("live connections: capped per network and in total; closing frees the slot", async () => {
  const s = await boot({ maxRooms: 100, maxStreams: 3, maxStreamsPerIp: 2 });
  const r = (await s.call("POST", "/api/rooms", { name: "Host" })).data;
  const one = await s.open(r.code, r.token, "203.0.113.1");
  const two = await s.open(r.code, r.token, "203.0.113.1");
  assert.deepEqual([one.status, two.status], [200, 200]);
  const third = await s.open(r.code, r.token, "203.0.113.1");
  assert.equal(third.status, 429);
  assert.match(third.error, /Too many game screens/);

  const otherNetwork = await s.open(r.code, r.token, "203.0.113.2");
  assert.equal(otherNetwork.status, 200, "a different network still gets in");
  const overTotal = await s.open(r.code, r.token, "203.0.113.3");
  assert.equal(overTotal.status, 503, "total cap reached");

  one.close();
  await settle();
  const again = await s.open(r.code, r.token, "203.0.113.1");
  assert.equal(again.status, 200, "closing a screen frees its slot");
  for (const x of [two, otherNetwork, again]) x.close();
  await settle();
  assert.equal((await s.call("GET", "/healthz")).data.streams, 0, "all connections accounted for");
  await s.stop();
});
