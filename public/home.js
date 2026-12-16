import { api, openCardMaker, savedCards, saveCard, deleteSavedCard, renderCardList, rememberRoom, toast } from "/cards.js";

document.getElementById("create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const btn = form.querySelector("button");
  const errEl = document.getElementById("create-error");
  errEl.textContent = "";
  btn.disabled = true;
  try {
    const name = form.elements.name.value;
    const data = await api("/api/rooms", { name });
    rememberRoom(data.code, { token: data.token, name });
    location.href = `/r/${data.code}`;
  } catch (err) {
    errEl.textContent = err.message;
    btn.disabled = false;
  }
});

document.getElementById("join-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = e.currentTarget.elements.code.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 4) {
    document.getElementById("join-error").textContent = "Enter the code from the host's screen";
    return;
  }
  location.href = `/r/${code}`;
});

function showMyCards() {
  const list = savedCards();
  const el = document.getElementById("my-cards");
  if (!list.length) {
    el.innerHTML = '<p class="muted small" style="margin:0">No cards yet.</p>';
    return;
  }
  renderCardList(el, list, (c) => [
    { label: "Edit", onClick: () => edit(c) },
    {
      label: "✕", className: "ghost", title: "Delete", onClick: () => {
        if (confirm(`Delete "${c.topic}"?`)) {
          deleteSavedCard(c.topic);
          showMyCards();
        }
      },
    },
  ]);
}

function edit(card = null) {
  openCardMaker({
    initial: card,
    showKeep: false,
    onSave: async (c) => {
      if (card && card.topic !== c.topic) deleteSavedCard(card.topic);
      saveCard(c);
      showMyCards();
      toast(`Saved "${c.topic}"`);
    },
  });
}

document.getElementById("make-card").addEventListener("click", () => edit());
showMyCards();
