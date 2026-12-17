import { api, openCardMaker, savedCards, saveCard, renderCardList, myRooms, rememberRoom, toast } from "/cards.js";

const code = location.pathname.split("/")[2].toUpperCase();
const $ = (id) => document.getElementById(id);

let token = myRooms()[code]?.token || null;
let view = null;
let themes = [];
let stream = null;

// Tiny element builder: everything players type goes in as text, never HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

const player = (id) => view.players.find((p) => p.id === id);
const nameOf = (id) => player(id)?.name || "Someone";
const dot = (id) => h("span", { class: "dot", style: `background:${player(id)?.color || "#888"}` });
const isHost = () => view.you.isHost;

async function act(type, extra = {}) {
  try {
    await api(`/api/rooms/${code}/actions`, { token, type, ...extra });
  } catch (err) {
    toast(err.message, 3000);
    throw err;
  }
}

// ---- header and players ------------------------------------------------------------

function setStatus(kind, text) {
  $("status").className = `status ${kind}`;
  $("status").textContent = text;
}

$("code").textContent = code;
$("share").addEventListener("click", async () => {
  const url = `${location.origin}/r/${code}`;
  const text = `Join my Blend In game! Room code ${code}`;
  if (navigator.share) {
    try { await navigator.share({ title: "Blend In", text, url }); return; } catch (err) { if (err.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(`${text}: ${url}`); toast("Invite link copied"); } catch { prompt("Copy this link:", url); }
});

function renderPlayers() {
  const r = view.round;
  const inLobby = view.phase === "lobby" || view.phase === "reveal";
  $("players-title").textContent = `Players (${view.players.length})`;
  $("host-note").textContent = isHost() ? "You're the host" : `Host: ${nameOf(view.hostId)}`;
  const sorted = view.roundsPlayed ? [...view.players].sort((a, b) => b.score - a.score) : view.players;
  $("players").replaceChildren(...sorted.map((p) => h("span", {
    class: `chip${p.connected ? "" : " offline"}${r?.turnPlayerId === p.id ? " turn" : ""}`,
    title: p.connected ? "" : "Not connected right now",
  },
  h("span", { class: "dot", style: `background:${p.color}` }),
  p.name + (p.id === view.you.id ? " (you)" : "") + (p.id === view.hostId ? " 👑" : ""),
  view.roundsPlayed ? h("span", { class: "score" }, `${p.score}`) : null,
  isHost() && inLobby && p.id !== view.you.id && !p.connected
    ? h("button", { title: `Remove ${p.name}`, onclick: () => confirm(`Remove ${p.name} from the room?`) && act("kick", { playerId: p.id }) }, "✕")
    : null)));
}

// ---- lobby -----------------------------------------------------------------------------

function lobby() {
  const s = view.settings;
  const host = isHost();
  const enough = view.players.length >= 3;
  const poolSize = themes.filter((t) => s.themes.includes(t.id)).reduce((n, t) => n + t.topics.length, 0)
    + (s.useCustom ? view.customCards.length : 0);

  const themeButtons = themes.map((t) => h("button", {
    class: "theme",
    "aria-pressed": String(s.themes.includes(t.id)),
    disabled: !host,
    title: t.topics.join(", "),
    onclick: () => act("settings", { themes: s.themes.includes(t.id) ? s.themes.filter((x) => x !== t.id) : [...s.themes, t.id] }),
  }, `${t.emoji} ${t.name}`));

  const seg = (value, label) => h("button", {
    "aria-pressed": String(s.clueMode === value), disabled: !host,
    onclick: () => act("settings", { clueMode: value }),
  }, label);

  const custom = h("div", { class: "cards-list" });
  if (view.customCards.length) {
    renderCardList(custom, view.customCards, (c) => [
      (host || c.by === nameOf(view.you.id)) && { label: "✕", className: "ghost", title: "Remove from room", onClick: () => act("removeCard", { cardId: c.id }) },
    ]);
  } else {
    custom.append(h("p", { class: "muted small", style: "margin:0" }, "No custom cards in this room yet."));
  }

  const inRoom = new Set(view.customCards.map((c) => c.topic.toLowerCase()));
  const mine = savedCards().filter((c) => !inRoom.has(c.topic.toLowerCase()));
  const mineList = h("div", { class: "cards-list" });
  if (mine.length) {
    renderCardList(mineList, mine, (c) => [{ label: "Add", onClick: () => act("addCard", { card: { topic: c.topic, words: c.words } }).then(() => toast(`Added "${c.topic}"`)) }]);
  }

  return [
    h("section", { class: "panel" },
      h("h2", {}, view.roundsPlayed ? `Round ${view.roundsPlayed} done. Ready for another?` : "Waiting for players"),
      h("p", { class: "muted" }, enough
        ? "Everyone in? Phones can lock during the game; they'll catch up when unlocked."
        : `Need at least 3 players. Tap Invite to share the code ${code}.`),
      host
        ? h("div", { class: "row" },
          h("button", { class: "big", style: "flex:2", disabled: !enough || !poolSize, onclick: () => act("start") }, poolSize ? "Start: random card" : "Turn on a theme first"),
          h("button", { class: "secondary big", style: "flex:1", disabled: !enough, onclick: pickCardDialog }, "Pick a card"))
        : h("p", { class: "muted" }, `Waiting for ${nameOf(view.hostId)} to start…`),
      view.roundsPlayed && host ? h("div", { class: "row", style: "margin-top:10px" },
        h("button", { class: "ghost", onclick: () => confirm("Reset everyone's score to 0?") && act("resetScores") }, "Reset scores")) : null),

    h("section", { class: "panel" },
      h("h2", {}, "Card themes"),
      h("p", { class: "muted small" }, host ? `Tap to turn themes on or off. ${poolSize} cards in play.` : `${poolSize} cards in play. The host picks the themes.`),
      h("div", { class: "themes" }, themeButtons,
        h("button", {
          class: "theme", "aria-pressed": String(s.useCustom), disabled: !host,
          onclick: () => act("settings", { useCustom: !s.useCustom }),
        }, `✍️ Custom cards (${view.customCards.length})`)),
      h("div", { class: "row", style: "margin-top:14px" },
        h("span", { class: "muted small" }, "Play"),
        h("div", { class: "seg" }, seg("typed", "Typed in the app"), seg("live", "Live, in person"))),
      h("p", { class: "muted small", style: "margin:10px 0 0" }, s.clueMode === "live"
        ? "Live: everyone checks their word, the app picks who goes first, then you play out loud. The host reveals the Imposter at the end."
        : "Typed: players type one clue each in turn, then vote in the app. Good for video calls.")),

    h("section", { class: "panel" },
      h("div", { class: "row", style: "justify-content:space-between;margin-bottom:10px" },
        h("h2", { style: "margin:0" }, "Custom cards"),
        h("button", { class: "secondary", onclick: makeCard }, "+ Make a card")),
      h("p", { class: "muted small" }, "Anyone can add cards with their own words before the round starts."),
      custom,
      mine.length ? h("div", { style: "margin-top:14px" }, h("h2", { style: "font-size:0.95rem" }, "Your saved cards"), mineList) : null),
  ];
}

// Host chooses a specific card; the round starts with it straight away.
function pickCardDialog() {
  let dlg = document.getElementById("pick-card");
  if (!dlg) {
    dlg = h("dialog", { id: "pick-card" });
    document.body.append(dlg);
  }
  const choose = (key, topic) => {
    if (!confirm(`Start a round with "${topic}"?`)) return;
    dlg.close();
    act("start", { cardKey: key }).catch(() => {});
  };
  const section = (title, cards) => h("div", { style: "margin-bottom:14px" },
    h("h2", { style: "font-size:0.95rem;margin-bottom:8px" }, title),
    h("div", { class: "themes" }, cards.map((c) => h("button", { class: "theme", onclick: () => choose(c.key, c.topic) }, c.topic))));
  dlg.replaceChildren(
    h("h2", {}, "Pick a card"),
    h("p", { class: "muted small" }, "Starts a round with this card. The secret word is still picked at random."),
    view.customCards.length ? section("✍️ Custom cards", view.customCards.map((c) => ({ key: `custom/${c.id}`, topic: c.topic }))) : null,
    themes.map((t) => section(`${t.emoji} ${t.name}`, t.cards)),
    h("button", { class: "secondary", onclick: () => dlg.close() }, "Cancel"));
  dlg.showModal();
}

function makeCard() {
  openCardMaker({
    onSave: async (card, { keep }) => {
      await act("addCard", { card });
      if (keep) saveCard(card);
      toast(`Added "${card.topic}"`);
    },
  });
}

// ---- round -------------------------------------------------------------------------------

let clueInput = null; // kept across re-renders so typing isn't interrupted

// Secrecy: the secret word (or "you're the Imposter") is never on screen
// except while you're deliberately looking at it. Every phone's main screen
// is the same 16 words with nothing highlighted.
let gateOpen = false;     // this round's word is showing on the cover screen
let peekTimer = null;
const PEEK_SECONDS = 3;

function roleContent() {
  const r = view.round;
  return r.you.isImposter
    ? h("div", { class: "role imposter" },
      h("div", { class: "label" }, "Shh, you're the"),
      h("div", { class: "big" }, "Imposter"),
      h("div", {}, "You don't know the word. Listen to the clues and blend in."))
    : h("div", { class: "role knower" },
      h("div", { class: "label" }, "The secret word is"),
      h("div", { class: "big" }, r.you.secretWord),
      h("div", {}, `Topic: ${r.topic}`));
}

// First thing each round: a cover screen, then the word, then "got it".
function gate() {
  const r = view.round;
  if (!gateOpen) {
    return h("section", { class: "panel gate" },
      h("div", { class: "gate-round" }, `Round ${r.number}`),
      h("h2", {}, "Your secret is ready"),
      h("p", {}, "Make sure nobody else can see your screen."),
      h("button", { class: "big", onclick: () => { gateOpen = true; render(); } }, "Show my word"));
  }
  return h("div", {},
    roleContent(),
    h("button", {
      class: "big", style: "margin-top:4px",
      onclick: async () => {
        gateOpen = false;
        render();
        try { await act("ack"); } catch { /* shown */ }
      },
    }, "Got it, hide it"));
}

// "Peek": shows your word for 3 seconds, then hides it again.
function peekOverlay() {
  let el = document.getElementById("peek");
  if (!el) {
    el = h("div", { id: "peek", role: "dialog", "aria-modal": "true", hidden: true, onclick: closePeek });
    document.body.append(el);
  }
  return el;
}
function closePeek() {
  clearInterval(peekTimer);
  peekTimer = null;
  const el = document.getElementById("peek");
  if (el) {
    el.hidden = true;
    el.replaceChildren(); // nothing secret left in the page
  }
}
function peek() {
  const el = peekOverlay();
  let left = PEEK_SECONDS;
  const count = h("div", { class: "countdown" }, `Hiding in ${left}`);
  el.replaceChildren(roleContent(), count, h("div", { class: "small" }, "Tap anywhere to hide now"));
  el.hidden = false;
  clearInterval(peekTimer);
  peekTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) closePeek();
    else count.textContent = `Hiding in ${left}`;
  }, 1000);
}
function peekBar() {
  return h("div", { class: "peek-bar" },
    h("button", { class: "secondary big", onclick: peek }, `👁  Peek at my word (${PEEK_SECONDS} s)`));
}

// Leaving the app (or locking the phone) hides everything secret at once, so
// the app-switcher snapshot can't show your word.
document.addEventListener("visibilitychange", () => {
  if (document.hidden && (gateOpen || peekTimer)) {
    gateOpen = false;
    closePeek();
    render();
  }
});

// The board: the same 16 words on every phone, nothing highlighted.
function topicCard({ secret = null, guessed = null, clickable = null } = {}) {
  const r = view.round;
  return h("section", { class: "panel board" },
    h("div", { class: "topic" }, h("h2", {}, r.topic), h("span", { class: "muted small" }, `Round ${r.number}`)),
    h("div", { class: "grid" }, r.words.map((w, i) => {
      const long = w.length >= 9 && !w.includes(" ");
      const cls = `word${long ? " long" : ""}${i === secret ? " secret" : ""}${i === guessed ? " guessed" : ""}`;
      return clickable
        ? h("button", { class: cls, onclick: () => clickable(i, w) }, w)
        : h("div", { class: cls }, w);
    })));
}

// ---- live mode ----

function liveStatus() {
  const r = view.round;
  if (r.firstPlayerId) {
    const me = r.firstPlayerId === view.you.id;
    return h("section", { class: "panel first" },
      h("div", { class: "label" }, "Who goes first"),
      h("div", { class: "who-first" }, dot(r.firstPlayerId), me ? "You!" : nameOf(r.firstPlayerId)),
      h("p", {}, "Then go around the circle: one clue each, out loud. Talk it over, then point at who you think the Imposter is."));
  }
  const waiting = r.participants.filter((id) => !r.ackedIds.includes(id));
  return h("section", { class: "panel" },
    h("h2", {}, `Checking words… ${r.ackedIds.length} of ${r.participants.length}`),
    h("p", { class: "muted", style: "margin:0" }, `Waiting on ${waiting.map(nameOf).join(", ")}.`),
    isHost() ? h("button", { class: "ghost", onclick: () => act("startTalking") }, "Start without them") : null);
}

function liveHost() {
  if (!isHost()) return null;
  return h("section", { class: "panel" },
    h("h2", {}, "Host"),
    h("p", { class: "muted small" }, "When everyone has pointed at a suspect (and a caught Imposter has had their guess), reveal the answer."),
    h("button", { class: "big", onclick: () => confirm("Reveal the Imposter and the word to everyone?") && act("reveal") }, "Reveal the Imposter"));
}

// Host can stop a round at any point (a test game, someone had to leave...).
// Everyone goes back to the lobby; nobody scores and nothing is revealed.
function endRoundPanel() {
  if (!isHost()) return null;
  return h("section", { class: "panel end-round" },
    h("p", { class: "muted small" }, "Need to stop? This ends the round for everyone. Nobody scores."),
    h("button", {
      class: "secondary",
      onclick: () => confirm("End this round for everyone? Nobody scores, and everyone goes back to the lobby.")
        && act("lobby").catch(() => {}),
    }, "End round"));
}

// ---- typed mode ----

function cluesPanel() {
  const r = view.round;
  const given = new Map(r.clues.map((c) => [c.playerId, c.text]));
  return h("section", { class: "panel" },
    h("h2", {}, "Clues"),
    h("div", { class: "clues" }, r.order.map((id) => {
      const now = r.turnPlayerId === id;
      const right = given.has(id)
        ? h("span", { class: "text" }, given.get(id) ?? "(skipped)")
        : h("span", { class: "pending" }, now ? "thinking…" : "");
      return h("div", { class: `clue${now ? " now" : ""}` }, dot(id), h("span", { class: "who" }, nameOf(id) + (id === view.you.id ? " (you)" : "")), right);
    })));
}

function clueAction() {
  const r = view.round;
  const mine = r.turnPlayerId === view.you.id;
  const skip = isHost() && !mine
    ? h("button", { class: "ghost", onclick: () => confirm(`Skip ${nameOf(r.turnPlayerId)}'s turn?`) && act("skip") }, `Skip ${nameOf(r.turnPlayerId)}`)
    : null;
  if (!mine) {
    return h("section", { class: "panel" },
      h("p", { style: "margin:0" }, `${nameOf(r.turnPlayerId)} is giving a clue…`), skip);
  }
  if (!clueInput) {
    clueInput = h("input", { type: "text", maxlength: "30", placeholder: "One word (or a short phrase)", autocomplete: "off", enterkeyhint: "send" });
  }
  const send = async () => {
    const text = clueInput.value.trim();
    if (!text) return clueInput.focus();
    try {
      await act("clue", { text });
      clueInput.value = "";
    } catch { /* toast already shown */ }
  };
  clueInput.onkeydown = (e) => { if (e.key === "Enter") send(); };
  const panel = h("section", { class: "panel" },
    h("h2", {}, "Your turn: give a clue"),
    h("div", { class: "row" }, h("div", { style: "flex:1;min-width:180px" }, clueInput), h("button", { onclick: send }, "Send")));
  queueMicrotask(() => clueInput.focus());
  return panel;
}

function votePanel() {
  const r = view.round;
  const others = r.participants.filter((id) => id !== view.you.id);
  const waiting = r.participants.filter((id) => !r.votedIds.includes(id));
  return h("section", { class: "panel" },
    h("h2", {}, "Who's the Imposter?"),
    h("p", { class: "muted small" }, r.yourVote ? "You can change your vote until everyone has voted." : "Talk it over, then vote."),
    h("div", { class: "vote-list" }, others.map((id) => h("button", {
      class: r.yourVote === id ? "mine" : "",
      onclick: () => act("vote", { targetId: id }),
    }, dot(id), nameOf(id), r.yourVote === id ? " ✓" : ""))),
    h("p", { class: "muted small", style: "margin:12px 0 0" },
      `${r.votedIds.length} of ${r.participants.length} voted` + (waiting.length ? `. Waiting on ${waiting.map(nameOf).join(", ")}.` : ".")),
    isHost() && r.votedIds.length && waiting.length
      ? h("button", { class: "ghost", onclick: () => confirm("Close voting with the votes so far?") && act("endVoting") }, "Close voting now")
      : null);
}

function guessPanel() {
  const r = view.round;
  if (r.you.isImposter) {
    return h("section", { class: "panel" },
      h("h2", {}, "You got caught! One guess:"),
      h("p", { class: "muted small" }, "Pick the secret word. Get it right and you still score."));
  }
  return h("section", { class: "panel outcome" },
    h("p", { class: "big" }, `Caught! ${nameOf(r.imposterId)} was the Imposter.`),
    h("p", { class: "muted" }, `${nameOf(r.imposterId)} gets one guess at the word…`));
}

// ---- results ----

const OUTCOMES = {
  "tie": (b) => [`It's a tie! ${b} escapes.`, `${b} +2`],
  "wrong-person": (b, accused) => [`Wrong person! ${accused} wasn't the Imposter.`, `${b} blended in: +2`],
  "escaped": (b) => [`${b} got away with it!`, `${b} +2`],
  "caught-guessed": (b) => [`${b} was caught… but guessed the word!`, `${b} +1`],
  "caught": (b) => [`Caught! ${b} was the Imposter.`, "Everyone else +1"],
};

function nextRoundPanel() {
  return h("section", { class: "panel" },
    isHost()
      ? h("div", { class: "row" },
        h("button", { class: "big", style: "flex:2", onclick: () => act("start") }, "Next round"),
        h("button", { class: "secondary big", style: "flex:1", onclick: () => act("lobby") }, "Lobby"))
      : h("p", { class: "muted", style: "margin:0" }, `Waiting for ${nameOf(view.hostId)} to start the next round…`));
}

function liveScoring() {
  const r = view.round;
  const imp = nameOf(r.imposterId);
  if (r.outcome) return null;
  if (!isHost()) return h("section", { class: "panel" }, h("p", { class: "muted", style: "margin:0" }, `${nameOf(view.hostId)} can record who won to keep score.`));
  const choice = (outcome, label) => h("button", { class: "secondary big", onclick: () => act("scoreLive", { outcome }) }, label);
  return h("section", { class: "panel" },
    h("h2", {}, "Who won? (optional, for scores)"),
    h("div", { style: "display:grid;gap:8px" },
      choice("caught", `Caught ${imp}, and they guessed wrong · everyone else +1`),
      choice("caught-guessed", `Caught ${imp}, but they guessed the word · ${imp} +1`),
      choice("escaped", `${imp} got away · ${imp} +2`)));
}

function reveal() {
  const r = view.round;
  const imp = nameOf(r.imposterId);
  const word = h("strong", { class: "mark" }, r.words[r.secretIndex]);
  if (r.mode === "live") {
    const [headline, points] = r.outcome ? OUTCOMES[r.outcome](imp) : [`${imp} was the Imposter!`, null];
    return [
      h("section", { class: "panel outcome" },
        h("p", { class: "big" }, headline),
        h("p", { class: "muted", style: "margin:0" }, "The word was ", word, points ? `. ${points}.` : ".")),
      liveScoring(),
      topicCard({ secret: r.secretIndex }),
      nextRoundPanel(),
    ];
  }
  const [headline, points] = OUTCOMES[r.outcome](imp, nameOf(r.accusedId));
  const tally = {};
  for (const t of Object.values(r.votes)) tally[t] = (tally[t] || 0) + 1;
  return [
    h("section", { class: "panel outcome" },
      h("p", { class: "big" }, headline),
      h("p", { class: "muted", style: "margin:0" }, "The word was ", word, `. ${points}.`),
      r.guessIndex != null && r.guessIndex !== r.secretIndex ? h("p", { class: "muted small" }, `${imp} guessed "${r.words[r.guessIndex]}".`) : null),
    topicCard({ secret: r.secretIndex, guessed: r.guessIndex }),
    cluesPanel(),
    h("section", { class: "panel" },
      h("h2", {}, "Votes"),
      h("table", { class: "votes" }, r.participants.map((id) => h("tr", {},
        h("td", {}, dot(id), " ", nameOf(id), id === r.imposterId ? " (Imposter)" : ""),
        h("td", {}, `${tally[id] || 0} vote${tally[id] === 1 ? "" : "s"}`),
        h("td", {}, r.votes[id] ? `voted ${nameOf(r.votes[id])}` : "didn't vote"))))),
    nextRoundPanel(),
  ];
}

// ---- render ---------------------------------------------------------------------------------

function render() {
  if (!view) return;
  renderPlayers();
  const r = view.round;
  let parts;
  if (r && view.phase !== "reveal" && view.phase !== "guess" && !r.you.acked) {
    parts = [gate()];
  } else {
    switch (view.phase) {
      case "lobby":
        parts = lobby();
        break;
      case "live":
        parts = [liveStatus(), peekBar(), topicCard(), liveHost()];
        break;
      case "clues":
        parts = [clueAction(), peekBar(), topicCard(), cluesPanel()];
        break;
      case "vote":
        parts = [votePanel(), cluesPanel(), peekBar(), topicCard()];
        break;
      case "guess":
        parts = [guessPanel(), topicCard(r.you.isImposter ? {
          clickable: (i, w) => confirm(`Guess "${w}"?`) && act("guess", { index: i }),
        } : {}), cluesPanel()];
        break;
      case "reveal":
        parts = reveal();
        break;
    }
  }
  if (r && view.phase !== "reveal") parts.push(endRoundPanel());
  if (view.phase !== "clues") clueInput = null;
  $("stage").replaceChildren(...parts.filter(Boolean));
  document.title = `${{ lobby: "Lobby", live: "Live", clues: "Clues", vote: "Vote!", guess: "Guess", reveal: "Results" }[view.phase]} · Blend In`;
}

// ---- connection --------------------------------------------------------------------------------

let lastPhase = null;
let lastRound = null;
function connect() {
  stream?.close();
  stream = new EventSource(`/api/rooms/${code}/events?token=${encodeURIComponent(token)}`);
  stream.onopen = () => setStatus("live", "Live");
  stream.onerror = () => {
    if (stream.readyState === EventSource.CLOSED) {
      // The server turned us away (busy, or too many screens on this network).
      setStatus("offline", "Busy, retrying…");
      setTimeout(connect, 10_000);
    } else {
      setStatus("offline", "Reconnecting…");
    }
  };
  stream.onmessage = (e) => {
    view = JSON.parse(e.data);
    if ((view.round?.number ?? null) !== lastRound) {
      lastRound = view.round?.number ?? null;
      gateOpen = false;
      closePeek();
    }
    if (view.phase !== lastPhase) {
      if (lastPhase && lastPhase !== "reveal" && lastPhase !== "lobby" && view.phase === "lobby") {
        toast(isHost() ? "Round ended. Back in the lobby." : `${nameOf(view.hostId)} ended the round.`, 3500);
      }
      if (lastPhase && navigator.vibrate) navigator.vibrate(60);
      lastPhase = view.phase;
      window.scrollTo({ top: 0 });
    }
    $("join").hidden = true;
    $("game").hidden = false;
    render();
  };
}

$("join-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  form.querySelector("button").disabled = true;
  $("join-error").textContent = "";
  try {
    const name = form.elements.name.value;
    const data = await api(`/api/rooms/${code}/join`, { name });
    token = data.token;
    rememberRoom(code, { token, name });
    connect();
  } catch (err) {
    $("join-error").textContent = err.message;
    form.querySelector("button").disabled = false;
  }
});

async function start() {
  let info;
  try {
    [info, { themes }] = await Promise.all([api(`/api/rooms/${code}`), api("/api/decks")]);
  } catch (err) {
    $("missing").hidden = false;
    if (err.status !== 404) {
      $("missing-title").textContent = "Can't reach Blend In";
      $("missing-text").textContent = "Check your connection and reload.";
    }
    return;
  }
  if (token) {
    try {
      // Confirms the saved token is still valid for this room.
      await api(`/api/rooms/${code}/join`, { token });
      return connect();
    } catch {
      token = null;
    }
  }
  $("join-title").textContent = `Join ${info.hostName}'s room`;
  $("join").hidden = false;
  $("join").querySelector("input").focus();
}

start();
