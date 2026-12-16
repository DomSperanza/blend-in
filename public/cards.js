// The custom card maker and the cards saved on this device. Shared by the
// home page (make cards ahead of time) and the room lobby (make or add cards).

const SAVED_KEY = "blend-in.my-cards";
export const MIN_WORDS = 8;
export const MAX_WORDS = 16;
const MAX_WORD = 24;
const MAX_TOPIC = 30;

export function savedCards() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveCard(card) {
  const list = savedCards().filter((c) => c.topic.toLowerCase() !== card.topic.toLowerCase());
  list.unshift({ topic: card.topic, words: card.words, savedAt: Date.now() });
  localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 50)));
}

export function deleteSavedCard(topic) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(savedCards().filter((c) => c.topic !== topic)));
}

// Same rules as the server, so mistakes show up before anything is sent.
export function checkCard(topic, rawWords) {
  topic = topic.replace(/\s+/g, " ").trim();
  if (!topic) return { error: "Give your card a topic" };
  if (topic.length > MAX_TOPIC) return { error: `Topic must be ${MAX_TOPIC} characters or fewer` };
  const words = [];
  for (const w of rawWords) {
    const s = w.replace(/\s+/g, " ").trim();
    if (!s) continue;
    if (s.length > MAX_WORD) return { error: `"${s.slice(0, 18)}…" is too long (max ${MAX_WORD} characters)` };
    if (words.some((x) => x.toLowerCase() === s.toLowerCase())) return { error: `"${s}" is on the card twice` };
    words.push(s);
  }
  if (words.length < MIN_WORDS) return { error: `Add at least ${MIN_WORDS} words (you have ${words.length})` };
  return { card: { topic, words } };
}

let dialog;

function buildDialog() {
  dialog = document.createElement("dialog");
  dialog.id = "card-maker";
  dialog.innerHTML = `
    <h2>Make a card</h2>
    <p class="muted small">A topic and ${MIN_WORDS}–${MAX_WORDS} words that fit it. The secret word is picked from these.
      Tip: paste a list (one per line or comma-separated) into the first box.</p>
    <label class="field"><span>Topic</span><input type="text" name="topic" maxlength="${MAX_TOPIC}" placeholder="Our family trip"></label>
    <div class="maker-grid"></div>
    <label class="row small muted" style="margin:4px 0 12px"><input type="checkbox" name="keep" checked> Save to my cards on this device</label>
    <p class="error" role="alert"></p>
    <div class="row">
      <button type="button" data-act="save">Save card</button>
      <button type="button" class="secondary" data-act="cancel">Cancel</button>
    </div>`;
  const grid = dialog.querySelector(".maker-grid");
  for (let i = 0; i < MAX_WORDS; i++) {
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = MAX_WORD;
    input.placeholder = `Word ${i + 1}${i < MIN_WORDS ? "" : " (optional)"}`;
    input.setAttribute("aria-label", `Word ${i + 1}`);
    grid.appendChild(input);
  }
  // Pasting a list spreads it across the boxes.
  grid.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text") || "";
    const items = text.split(/[\n,;\t]/).map((s) => s.trim()).filter(Boolean);
    if (items.length < 2) return;
    e.preventDefault();
    const inputs = [...grid.querySelectorAll("input")];
    let i = inputs.indexOf(e.target);
    for (const item of items) {
      while (i < inputs.length && inputs[i].value.trim()) i++;
      if (i >= inputs.length) break;
      inputs[i++].value = item.slice(0, MAX_WORD);
    }
  });
  dialog.querySelector('[data-act="cancel"]').addEventListener("click", () => dialog.close());
  document.body.appendChild(dialog);
}

// Opens the maker. onSave({topic, words}) may return a promise; if it throws,
// the error is shown and the maker stays open.
export function openCardMaker({ onSave, initial = null, showKeep = true }) {
  if (!dialog) buildDialog();
  const topicEl = dialog.querySelector('input[name="topic"]');
  const inputs = [...dialog.querySelectorAll(".maker-grid input")];
  const keep = dialog.querySelector('input[name="keep"]');
  const errEl = dialog.querySelector(".error");
  const saveBtn = dialog.querySelector('[data-act="save"]');
  topicEl.value = initial?.topic || "";
  inputs.forEach((el, i) => { el.value = initial?.words?.[i] || ""; });
  keep.closest("label").hidden = !showKeep;
  errEl.textContent = "";
  saveBtn.disabled = false;
  saveBtn.onclick = async () => {
    const { card, error } = checkCard(topicEl.value, inputs.map((el) => el.value));
    if (error) {
      errEl.textContent = error;
      return;
    }
    saveBtn.disabled = true;
    try {
      await onSave(card, { keep: showKeep && keep.checked });
      dialog.close();
    } catch (err) {
      errEl.textContent = err.message;
      saveBtn.disabled = false;
    }
  };
  dialog.showModal();
  topicEl.focus();
}

// Renders a list of card summaries with action buttons.
export function renderCardList(container, cards, actions) {
  container.replaceChildren(...cards.map((c) => {
    const item = document.createElement("div");
    item.className = "card-item";
    const info = document.createElement("div");
    info.className = "info";
    const topic = document.createElement("div");
    topic.className = "topic";
    topic.textContent = c.topic + (c.by ? ` · by ${c.by}` : "");
    const words = document.createElement("div");
    words.className = "words";
    words.textContent = `${c.words.length} words: ${c.words.join(", ")}`;
    info.append(topic, words);
    item.appendChild(info);
    for (const a of actions(c)) {
      if (!a) continue;
      const b = document.createElement("button");
      b.className = a.className || "secondary";
      b.textContent = a.label;
      if (a.title) b.title = a.title;
      b.disabled = Boolean(a.disabled);
      b.addEventListener("click", a.onClick);
      item.appendChild(b);
    }
    return item;
  }));
}

export async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let toastTimer;
export function toast(msg, ms = 2000) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

// Which rooms this device has joined: { [code]: { token, name } }
const ROOMS_KEY = "blend-in.rooms";
export function myRooms() {
  try { return JSON.parse(localStorage.getItem(ROOMS_KEY)) || {}; } catch { return {}; }
}
export function rememberRoom(code, info) {
  const all = myRooms();
  all[code] = { ...all[code], ...info, at: Date.now() };
  localStorage.setItem(ROOMS_KEY, JSON.stringify(all));
}
