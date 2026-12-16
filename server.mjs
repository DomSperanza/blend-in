// Blend In server: rooms API, one private live stream (Server-Sent Events) per
// player, and static files. No dependencies: Node's http and SQLite.
//
// Environment: PORT (default 3000), DATA_DIR (default ./data)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { createRoom, addPlayer, applyAction, viewFor, GameError } from "./game.mjs";
import { deckSummary } from "./cards.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");

const BODY_LIMIT = 8192;
const ROOMS_PER_IP_PER_HOUR = 30;
const ROOM_TTL_MS = 7 * 24 * 3_600_000; // forget rooms idle for a week

// Overload protection (override with environment variables if ever needed).
export const DEFAULT_LIMITS = {
  // Most rooms kept open at once. When full, the oldest abandoned room (nobody
  // connected, idle over an hour) makes way, so spam can't lock real players out.
  maxRooms: Number(process.env.MAX_ROOMS || 2000),
  maxStreams: Number(process.env.MAX_STREAMS || 3000),             // live connections in total
  maxStreamsPerIp: Number(process.env.MAX_STREAMS_PER_IP || 40),   // per home/office network
};
const ABANDONED_MS = 3_600_000;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// ---- storage: rooms live in memory, saved to SQLite so redeploys keep games ----

export function openStore(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS rooms (
      code        TEXT PRIMARY KEY,
      data        TEXT NOT NULL,
      updated_at  INTEGER NOT NULL
    );
  `);
  const save = db.prepare("INSERT INTO rooms (code, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at");
  const purge = db.prepare("DELETE FROM rooms WHERE updated_at < ?");
  const remove = db.prepare("DELETE FROM rooms WHERE code = ?");
  return {
    load(since) {
      return db.prepare("SELECT data FROM rooms WHERE updated_at >= ?").all(since).map((row) => JSON.parse(row.data));
    },
    save(room) { save.run(room.code, JSON.stringify(room), room.updatedAt); },
    purge(before) { return purge.run(before).changes; },
    remove(code) { remove.run(code); },
    close() { db.close(); },
  };
}

// ---- http helpers -------------------------------------------------------------------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
};

function sendJson(res, status, data) {
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > BODY_LIMIT) {
        reject(new HttpError(413, "Request too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(new HttpError(400, "Body must be JSON")); }
    });
    req.on("error", reject);
  });
}

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sendFile(res, file) {
  const type = CONTENT_TYPES[path.extname(file)];
  fs.readFile(file, (err, data) => {
    if (err || !type) return sendJson(res, 404, { error: "Not found" });
    res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(data);
  });
}

// Rooms saved by older versions: the hidden player used to be "the Blender",
// and Live mode used to be called "spoken".
export function upgradeRoom(room) {
  if ("lastBlenderId" in room) {
    room.lastImposterId = room.lastBlenderId;
    delete room.lastBlenderId;
  }
  if (room.round && "blenderId" in room.round) {
    room.round.imposterId = room.round.blenderId;
    delete room.round.blenderId;
  }
  if (room.settings?.clueMode === "spoken") room.settings.clueMode = "live";
  if (room.round) {
    room.round.mode ??= "typed";
    room.round.acks ??= {};
  }
  return room;
}

// ---- app -----------------------------------------------------------------------------

export function createApp({ store, now = () => Date.now(), rand = Math.random, limits = DEFAULT_LIMITS }) {
  const rooms = new Map(store.load(now() - ROOM_TTL_MS).map((r) => [r.code, upgradeRoom(r)]));
  const streams = new Map(); // room code -> Map(response -> playerId)
  const perIp = new Map();   // client IP -> open live connections
  let streamCount = 0;
  const newId = () => crypto.randomBytes(12).toString("base64url");

  const connectedFn = (code) => (playerId) => {
    for (const id of (streams.get(code) || new Map()).values()) if (id === playerId) return true;
    return false;
  };

  function push(room) {
    const isConnected = connectedFn(room.code);
    for (const [res, playerId] of streams.get(room.code) || []) {
      res.write(`data: ${JSON.stringify(viewFor(room, playerId, { isConnected }))}\n\n`);
    }
  }

  function commit(room) {
    store.save(room);
    push(room);
  }

  const heartbeat = setInterval(() => {
    for (const set of streams.values()) for (const res of set.keys()) res.write(": ping\n\n");
  }, 25_000);
  heartbeat.unref();
  const janitor = setInterval(() => {
    const cutoff = now() - ROOM_TTL_MS;
    for (const [code, room] of rooms) if (room.updatedAt < cutoff && !streams.has(code)) rooms.delete(code);
    store.purge(cutoff);
  }, 3_600_000);
  janitor.unref();

  const created = new Map();
  function checkCreateRate(ip) {
    const hourAgo = now() - 3_600_000;
    const recent = (created.get(ip) || []).filter((t) => t > hourAgo);
    if (recent.length >= ROOMS_PER_IP_PER_HOUR) throw new HttpError(429, "Too many new rooms; try again later");
    recent.push(now());
    created.set(ip, recent);
  }

  // Makes space for a new room by clearing the oldest abandoned one.
  function makeRoomSpace() {
    if (rooms.size < limits.maxRooms) return;
    const cutoff = now() - ABANDONED_MS;
    let oldest = null;
    for (const room of rooms.values()) {
      if (streams.has(room.code) || room.updatedAt >= cutoff) continue;
      if (!oldest || room.updatedAt < oldest.updatedAt) oldest = room;
    }
    if (!oldest) throw new HttpError(503, "Blend In is very busy right now. Please try again in a few minutes.");
    rooms.delete(oldest.code);
    store.remove(oldest.code);
  }

  function newCode() {
    for (;;) {
      const code = [...crypto.randomBytes(5)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
      if (!rooms.has(code)) return code;
    }
  }

  const getRoom = (code) => {
    const room = rooms.get(String(code || "").toUpperCase());
    if (!room) throw new HttpError(404, "No room with that code");
    return room;
  };
  const byToken = (room, token) => {
    const p = typeof token === "string" && room.players.find((x) => x.token === token);
    if (!p) throw new HttpError(403, "Join this room first");
    return p;
  };

  async function api(req, res, url, ip) {
    const parts = url.pathname.split("/").filter(Boolean); // ["api", "rooms", code, ...]
    const method = req.method;

    if (url.pathname === "/api/decks" && method === "GET") return sendJson(res, 200, { themes: deckSummary() });

    if (parts.length === 2 && parts[1] === "rooms" && method === "POST") {
      const body = await readBody(req);
      checkCreateRate(ip);
      makeRoomSpace();
      const { room, player } = createRoom({ code: newCode(), hostName: body.name, now: now(), newId });
      rooms.set(room.code, room);
      store.save(room);
      return sendJson(res, 201, { code: room.code, playerId: player.id, token: player.token });
    }

    if (parts[1] !== "rooms" || parts.length < 3) throw new HttpError(404, "Not found");
    const room = getRoom(parts[2]);
    const isConnected = connectedFn(room.code);

    if (parts.length === 3 && method === "GET") {
      const host = room.players.find((p) => p.id === room.hostId);
      return sendJson(res, 200, { code: room.code, hostName: host?.name, players: room.players.length, phase: room.round?.phase || "lobby" });
    }

    if (parts.length === 4 && parts[3] === "join" && method === "POST") {
      const body = await readBody(req);
      const mine = typeof body.token === "string" && room.players.find((p) => p.token === body.token);
      if (mine) return sendJson(res, 200, { playerId: mine.id, token: mine.token });
      const { player } = addPlayer(room, body.name, { now: now(), newId, isConnected });
      commit(room);
      return sendJson(res, 201, { playerId: player.id, token: player.token });
    }

    if (parts.length === 4 && parts[3] === "events" && method === "GET") {
      const player = byToken(room, url.searchParams.get("token"));
      if (streamCount >= limits.maxStreams) throw new HttpError(503, "Blend In is very busy right now. Retrying shortly.");
      if ((perIp.get(ip) || 0) >= limits.maxStreamsPerIp) throw new HttpError(429, "Too many game screens open on your network. Close some tabs.");
      streamCount += 1;
      perIp.set(ip, (perIp.get(ip) || 0) + 1);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write("retry: 2000\n\n");
      if (!streams.has(room.code)) streams.set(room.code, new Map());
      streams.get(room.code).set(res, player.id);
      push(room); // everyone sees this player come online; this player gets their view
      req.on("close", () => {
        streamCount -= 1;
        const left = (perIp.get(ip) || 1) - 1;
        if (left) perIp.set(ip, left);
        else perIp.delete(ip);
        const set = streams.get(room.code);
        set?.delete(res);
        if (set && !set.size) streams.delete(room.code);
        push(room);
      });
      return;
    }

    if (parts.length === 4 && parts[3] === "actions" && method === "POST") {
      const body = await readBody(req);
      const player = byToken(room, body.token);
      applyAction(room, player.id, body, { rand, now: now(), newId, isConnected });
      commit(room);
      return sendJson(res, 200, { ok: true });
    }

    throw new HttpError(404, "Not found");
  }

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    const ip = String(req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "");
    try {
      if (url.pathname === "/healthz") return sendJson(res, 200, { ok: true, rooms: rooms.size, streams: streamCount });
      if (url.pathname.startsWith("/api/")) return await api(req, res, url, ip);
      if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "Method not allowed");
      if (url.pathname === "/") return sendFile(res, path.join(PUBLIC_DIR, "index.html"));
      if (/^\/r\/[A-Za-z0-9]{4,10}\/?$/.test(url.pathname)) return sendFile(res, path.join(PUBLIC_DIR, "room.html"));
      let decoded;
      try { decoded = decodeURIComponent(url.pathname); } catch { throw new HttpError(404, "Not found"); }
      const file = path.normalize(path.join(PUBLIC_DIR, decoded));
      if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(404, "Not found");
      return sendFile(res, file);
    } catch (err) {
      if (err instanceof HttpError || err instanceof GameError) return sendJson(res, err.status, { error: err.message });
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: "Something went wrong" });
      else res.end();
    }
  }

  function close() {
    clearInterval(heartbeat);
    clearInterval(janitor);
    for (const set of streams.values()) for (const res of set.keys()) res.end();
    streams.clear();
  }

  return { handle, close, rooms };
}

// ---- main ------------------------------------------------------------------------------

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = openStore(path.join(DATA_DIR, "blend-in.db"));
  const app = createApp({ store });
  const server = http.createServer(app.handle);
  server.listen(PORT, () => console.log(`Blend In listening on :${PORT}, ${app.rooms.size} rooms loaded from ${DATA_DIR}`));
  const shutdown = () => {
    app.close();
    server.close(() => { store.close(); process.exit(0); });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
