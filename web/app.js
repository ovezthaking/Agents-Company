import { OfficeWorld3D } from "./world3d.js";

const STATUS_LABELS = {
  idle: "Bezczynny",
  thinking: "Myśli i planuje…",
  coding: "Pisze kod…",
  terminal: "Kompiluje / testuje…",
  research: "Analizuje pliki…",
  done: "Gotowe!",
  error: "Błąd",
  firing: "Zwalniany…",
};

const CAT_LABELS = {
  web: "Strona WWW",
  "web-games": "Gra Web (Browser)",
  "native-games": "Natywna Gra Desktop",
};

const ROOM_CAPACITIES = {
  ceo: 4,
  web: 7,
  "web-games": 7,
  "native-games": 6,
  qa: 7,
};

const CAMERA_LABELS = {
  fpp: "FPP",
  tpp: "TPP",
  top: "Góra",
};

let state = null;
let models = [];
let activeEmpId = null;
let pendingFireEmpId = null;
let soundOn = true;
let audioCtx = null;

function playSfx(kind) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    const now = audioCtx.currentTime;
    if (kind === "send") {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.09);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    } else if (kind === "done") {
      osc.frequency.setValueAtTime(523, now);
      osc.frequency.setValueAtTime(659, now + 0.08);
      osc.frequency.setValueAtTime(784, now + 0.16);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    } else if (kind === "fire") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.42);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    } else {
      osc.frequency.setValueAtTime(660, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    }
    osc.start(now);
    osc.stop(now + 0.48);
  } catch {}
}

function toast(text, type = "info") {
  const wrap = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = text;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));
}

async function apiGet(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

async function apiPost(url, body = {}) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({ ok: false, message: "Błąd odpowiedzi serwera" }));
  if (!r.ok) throw new Error(data.message || `HTTP ${r.status}`);
  return data;
}

function isAnyOverlayOpen() {
  return (
    !document.getElementById("talk-drawer").classList.contains("hidden") ||
    !document.getElementById("hire-modal").classList.contains("hidden") ||
    !document.getElementById("showroom-modal").classList.contains("hidden") ||
    !document.getElementById("preview-modal").classList.contains("hidden") ||
    !document.getElementById("help-modal").classList.contains("hidden") ||
    !document.getElementById("fire-modal").classList.contains("hidden")
  );
}

function syncCrosshairVisibility(mode, hasTarget) {
  const ch = document.getElementById("fpp-crosshair");
  if (!ch) return;
  ch.classList.toggle("hidden", mode !== "fpp" || isAnyOverlayOpen());
  ch.classList.toggle("active-target", !!hasTarget);
}

let world = null;
world = new OfficeWorld3D(
  document.getElementById("canvas-wrap"),
  document.getElementById("labels-layer"),
  {
    isUiModalOpen: () => isAnyOverlayOpen(),
    onInteractEmployee: (empId) => openTalkDrawer(empId),
    onInteractVacantDesk: (deskId) => openHireModal(deskId),
    onOpenLaptop: () => openShowroomModal("desks"),
    onOpenShowroom: () => openShowroomModal("projects"),
    onDrinkCoffee: () => {
      world?.drinkEspresso();
      playSfx("done");
      toast("Wypiłeś podwójne espresso! Szybszy chód Szefa przez 15 sekund ☕", "ok");
    },
    onPointerLockChanged: (locked) => {
      const sub = document.getElementById("hud-sub");
      const mode = world ? world.cameraMode : "fpp";
      if (mode === "fpp") {
        sub.textContent = locked
          ? "Tryb FPP aktywny • WASD ruch • E/Klik interakcja • Esc kursor"
          : "Tryb FPP • Kliknij w ekran aby rozglądać się myszką";
      }
    },
    onCameraChanged: (mode) => {
      document.getElementById("btn-camera").textContent = `Kamera: ${CAMERA_LABELS[mode] || mode}`;
      const sub = document.getElementById("hud-sub");
      sub.textContent =
        mode === "fpp"
          ? "Tryb FPP • Kliknij w ekran aby rozglądać się myszką"
          : mode === "tpp"
          ? "Widok TPP zza pleców Szefa • WASD + mysz"
          : "Widok taktyczny z góry • Kliknij podłogę lub biurko";
      syncCrosshairVisibility(mode, !!world?.nearbyTarget);
    },
    onNearbyTarget: (target) => {
      const el = document.getElementById("interact-prompt");
      const mode = world ? world.cameraMode : "fpp";
      syncCrosshairVisibility(mode, !!target);
      if (!target || isAnyOverlayOpen()) {
        el.classList.add("hidden");
        return;
      }
      document.getElementById("interact-text").textContent = target.label;
      el.classList.remove("hidden");
      el.onclick = () => world?.triggerTarget(target);
    },
  }
);

function populateModelSelect(sel, selectedId) {
  sel.innerHTML = models
    .map((m) => `<option value="${escapeHtml(m.id)}" ${m.id === selectedId ? "selected" : ""}>${escapeHtml(m.label)} — ${escapeHtml(m.role_hint)}</option>`)
    .join("");
}

function updateHud() {
  if (!state) return;
  const pill = document.getElementById("agy-pill");
  const txt = document.getElementById("agy-text");
  pill.classList.toggle("online", !!state.antigravity_connected);
  pill.classList.toggle("offline", !state.antigravity_connected);
  txt.textContent = state.antigravity_connected ? "Antigravity LIVE" : "Offline (uruchom z Antigravity)";

  document.getElementById("stat-rep").textContent = state.reputation;
  document.getElementById("stat-team").textContent = `${state.employees.length}/${state.desks.length}`;
  const active = state.employees.filter((e) => ["thinking", "coding", "terminal", "research"].includes(e.status)).length;
  document.getElementById("stat-active").textContent = active;
  document.getElementById("stat-projects").textContent = state.projects.length;
  document.getElementById("tab-proj-count").textContent = state.projects.length;
  document.getElementById("tab-desk-count").textContent = state.desks.length;
}

function openTalkDrawer(empId) {
  const emp = state?.employees?.find((e) => e.id === empId);
  if (!emp) return;
  world.releasePointer();
  activeEmpId = empId;
  world.setActiveTalkEmployee(empId);
  playSfx("click");
  renderTalkDrawer(emp);
  document.getElementById("talk-drawer").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  document.getElementById("td-input").focus();
}

function closeTalkDrawer() {
  activeEmpId = null;
  world.setActiveTalkEmployee(null);
  document.getElementById("talk-drawer").classList.add("hidden");
  syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
}

function renderTalkDrawer(emp) {
  document.getElementById("td-avatar").textContent = emp.name[0]?.toUpperCase() || "?";
  document.getElementById("td-avatar").style.background = emp.shirt_color || "#3b82f6";
  document.getElementById("td-name").textContent = emp.name;
  document.getElementById("td-title").textContent = emp.title;
  document.getElementById("td-dept").textContent = emp.department;
  document.getElementById("td-status").textContent = STATUS_LABELS[emp.status] || emp.status;
  document.getElementById("td-stats").textContent = `${emp.total_steps} kroków • ${emp.total_input_tokens + emp.total_output_tokens} tok`;

  populateModelSelect(document.getElementById("td-model"), emp.model_id);

  const projSel = document.getElementById("td-project");
  const prevVal = projSel.dataset.empId === emp.id ? projSel.value : emp.active_project_slug;
  projSel.dataset.empId = emp.id;
  const opts = [`<option value="">(Automatyczny / wybierz)</option>`];
  for (const p of state.projects) {
    opts.push(`<option value="${escapeHtml(p.slug)}" data-cat="${escapeHtml(p.category)}" ${p.slug === prevVal ? "selected" : ""}>[${escapeHtml(p.category)}] ${escapeHtml(p.title)}</option>`);
  }
  projSel.innerHTML = opts.join("");

  const isNative = emp.department === "native-games";
  document.getElementById("td-native-stack").classList.toggle("hidden", !isNative);

  renderTalkProjectActions(emp);

  const chat = document.getElementById("td-chat");
  const wasAtBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
  chat.innerHTML = emp.chat.map((t) => {
    const who = t.sender === "boss" ? "Ty (Szef)" : t.sender === "employee" ? emp.name : "System";
    const link = t.conversation_id ? `<a href="conversation://${escapeHtml(t.conversation_id)}" title="Otwórz wątek w Antigravity">Wątek ↗</a>` : "";
    return `
      <div class="chat-msg ${escapeHtml(t.sender)}">
        <div class="chat-msg-head"><span>${escapeHtml(who)}</span>${link}</div>
        <div>${escapeHtml(t.text)}</div>
      </div>
    `;
  }).join("");
  if (wasAtBottom) chat.scrollTop = chat.scrollHeight;
}

function renderTalkProjectActions(emp) {
  const wrap = document.getElementById("td-project-actions");
  const slug = document.getElementById("td-project").value || emp.active_project_slug;
  const proj = state.projects.find((p) => p.slug === slug);
  if (!proj) {
    wrap.innerHTML = "";
    return;
  }
  const btns = [];
  if (proj.category === "native-games") {
    if (proj.has_run_sh) {
      btns.push(`<button class="btn btn-green btn-sm" data-launch="${escapeHtml(proj.slug)}">▶ Uruchom natywną grę na pulpicie</button>`);
    } else {
      btns.push(`<span class="tiny-meta">Brak run.sh — poproś ${escapeHtml(emp.name)} o kompilację i run.sh</span>`);
    }
  } else if (proj.preview_url) {
    btns.push(`<button class="btn btn-gold btn-sm" data-preview="${escapeHtml(proj.preview_url)}" data-ptitle="${escapeHtml(proj.title)}">▶ Podgląd / Zagraj</button>`);
  }
  btns.push(`<button class="btn btn-sm" data-qa="${escapeHtml(proj.slug)}" data-cat="${escapeHtml(proj.category)}">Wyślij do QA</button>`);
  wrap.innerHTML = btns.join("");
  bindProjectButtons(wrap);
}

function bindProjectButtons(root) {
  root.querySelectorAll("[data-preview]").forEach((btn) => {
    btn.onclick = () => openPreviewModal(btn.dataset.ptitle, btn.dataset.preview);
  });
  root.querySelectorAll("[data-launch]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/projects/${encodeURIComponent(btn.dataset.launch)}/launch`, { category: "native-games" });
        toast(res.message, "ok");
        playSfx("done");
      } catch (err) {
        toast(err.message, "error");
      }
    };
  });
  root.querySelectorAll("[data-qa]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/projects/${encodeURIComponent(btn.dataset.qa)}/qa`, { category: btn.dataset.cat });
        toast(res.message, "ok");
        playSfx("send");
        await refreshState();
      } catch (err) {
        toast(err.message, "error");
      }
    };
  });
}

function openHireModal(preferredDeskId = "") {
  world.releasePointer();
  const occupied = new Set((state?.employees || []).map((e) => e.desk_id));
  const vacant = (state?.desks || []).filter((d) => !occupied.has(d.id));
  if (vacant.length === 0) {
    toast("Brak wolnych biurek! Otwieram Laptop Szefa, abyś mógł dostawić nowe biurko.", "info");
    openShowroomModal("desks");
    return;
  }
  const deskSel = document.getElementById("hire-desk");
  deskSel.innerHTML = vacant.map((d) => {
    const room = state.rooms.find((r) => r.id === d.room_id);
    return `<option value="${escapeHtml(d.id)}" ${d.id === preferredDeskId ? "selected" : ""}>${escapeHtml(d.label)} — ${escapeHtml(room?.name || d.room_id)}</option>`;
  }).join("");
  populateModelSelect(document.getElementById("hire-model"), "gemini-4-neon-medium");
  document.getElementById("hire-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  document.getElementById("hire-name").focus();
}

function openShowroomModal(activeTab = "desks") {
  world.releasePointer();
  renderShowroom();
  document.getElementById("showroom-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  switchTab(activeTab);
}

function switchTab(name) {
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
}

function renderShowroom() {
  if (!state) return;

  // 1. Desks & Office Expansion tab
  const dWrap = document.getElementById("tab-desks");
  const prodRooms = state.rooms.filter((r) => r.id !== "lounge");
  const countByRoom = {};
  for (const d of state.desks) countByRoom[d.room_id] = (countByRoom[d.room_id] || 0) + 1;
  const prevRoomSel = dWrap.querySelector("#add-desk-room")?.value || "native-games";

  const roomOptions = prodRooms.map((r) => {
    const cur = countByRoom[r.id] || 0;
    const cap = ROOM_CAPACITIES[r.id] || 6;
    const full = cur >= cap ? " (PEŁNY)" : "";
    return `<option value="${escapeHtml(r.id)}" ${r.id === prevRoomSel ? "selected" : ""}>${escapeHtml(r.name)} (${cur}/${cap} biurek)${full}</option>`;
  }).join("");

  const empByDesk = new Map(state.employees.map((e) => [e.desk_id, e]));
  const deskCards = state.desks.map((d) => {
    const room = state.rooms.find((r) => r.id === d.room_id);
    const emp = empByDesk.get(d.id);
    return `
      <div class="card">
        <h3>${escapeHtml(d.label)}</h3>
        <div class="card-meta">
          <span class="badge-dept">${escapeHtml(room?.name || d.room_id)}</span>
          <span>${emp ? `Zajęte: ${escapeHtml(emp.name)}` : "Wolne stanowisko"}</span>
        </div>
        <p>Pozycja 3D: (${d.x.toFixed(1)}, ${d.z.toFixed(1)})</p>
        <div class="card-actions">
          ${emp
            ? `<button class="btn btn-gold btn-sm" data-talk="${escapeHtml(emp.id)}">Porozmawiaj</button>`
            : `<button class="btn btn-green btn-sm" data-hire-desk="${escapeHtml(d.id)}">Zatrudnij tutaj</button>
               <button class="btn btn-danger btn-sm" data-remove-desk="${escapeHtml(d.id)}">Usuń biurko</button>`
          }
        </div>
      </div>
    `;
  }).join("");

  dWrap.innerHTML = `
    <form class="desk-buy-bar" id="add-desk-form">
      <label>
        <span>Wybierz pokój do dostawienia stanowiska</span>
        <select id="add-desk-room">${roomOptions}</select>
      </label>
      <label>
        <span>Nazwa biurka (opcjonalnie)</span>
        <input type="text" id="add-desk-label" placeholder="np. Stanowisko Silnikowe #3" />
      </label>
      <button type="submit" class="btn btn-gold">+ Wstaw nowe biurko</button>
    </form>
    <div class="card-grid">${deskCards}</div>
  `;

  dWrap.querySelector("#add-desk-form").onsubmit = async (ev) => {
    ev.preventDefault();
    const room_id = dWrap.querySelector("#add-desk-room").value;
    const label = dWrap.querySelector("#add-desk-label").value.trim();
    try {
      const res = await apiPost("/api/desks/add", { room_id, label });
      toast(res.message, "ok");
      playSfx("done");
      await refreshState();
    } catch (err) {
      toast(err.message, "error");
    }
  };
  dWrap.querySelectorAll("[data-hire-desk]").forEach((btn) => {
    btn.onclick = () => {
      document.getElementById("showroom-modal").classList.add("hidden");
      openHireModal(btn.dataset.hireDesk);
    };
  });
  dWrap.querySelectorAll("[data-remove-desk]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/desks/${encodeURIComponent(btn.dataset.removeDesk)}/remove`, {});
        toast(res.message, "ok");
        playSfx("click");
        await refreshState();
      } catch (err) {
        toast(err.message, "error");
      }
    };
  });
  dWrap.querySelectorAll("[data-talk]").forEach((btn) => {
    btn.onclick = () => {
      document.getElementById("showroom-modal").classList.add("hidden");
      openTalkDrawer(btn.dataset.talk);
    };
  });

  // 2. Projects tab
  const projWrap = document.getElementById("tab-projects");
  if (state.projects.length === 0) {
    projWrap.innerHTML = `<p class="help-note">Brak jeszcze gotowych projektów. Podejdź do pracownika w biurze albo wybierz kontrakt z zakładki <strong>Tablica Kontraktów</strong>!</p>`;
  } else {
    projWrap.innerHTML = `<div class="card-grid">` + state.projects.map((p) => `
      <div class="card">
        <h3>${escapeHtml(p.title)}</h3>
        <div class="card-meta">
          <span class="badge-dept">${escapeHtml(CAT_LABELS[p.category] || p.category)}</span>
          ${p.native_stack ? `<span class="badge-dept">${escapeHtml(p.native_stack)}</span>` : ""}
          <span>${p.files.length} plików</span>
        </div>
        <p>${escapeHtml(p.path)}</p>
        <div class="card-actions">
          ${p.category === "native-games"
            ? (p.has_run_sh ? `<button class="btn btn-green btn-sm" data-launch="${escapeHtml(p.slug)}">▶ Uruchom na pulpicie</button>` : `<span class="tiny-meta">Brak run.sh</span>`)
            : (p.preview_url ? `<button class="btn btn-gold btn-sm" data-preview="${escapeHtml(p.preview_url)}" data-ptitle="${escapeHtml(p.title)}">▶ Podgląd / Zagraj</button>` : `<span class="tiny-meta">Brak index.html</span>`)
          }
          <button class="btn btn-sm" data-qa="${escapeHtml(p.slug)}" data-cat="${escapeHtml(p.category)}">QA</button>
        </div>
      </div>
    `).join("") + `</div>`;
    bindProjectButtons(projWrap);
  }

  // 3. Contracts tab
  const cWrap = document.getElementById("tab-contracts");
  cWrap.innerHTML = `<div class="card-grid">` + state.contracts.map((c) => `
    <div class="card">
      <h3>${escapeHtml(c.title)}</h3>
      <div class="card-meta">
        <span class="badge-dept">${escapeHtml(CAT_LABELS[c.category] || c.category)}</span>
      </div>
      <p>${escapeHtml(c.prompt)}</p>
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-contract="${escapeHtml(c.id)}">Przydziel działowi</button>
      </div>
    </div>
  `).join("") + `</div>`;
  cWrap.querySelectorAll("[data-contract]").forEach((btn) => {
    btn.onclick = () => {
      const c = state.contracts.find((x) => x.id === btn.dataset.contract);
      if (!c) return;
      const emp = state.employees.find((e) => e.department === c.department) || state.employees[0];
      if (!emp) return toast("Brak pracowników w tym dziale — zatrudnij kogoś!", "error");
      document.getElementById("showroom-modal").classList.add("hidden");
      openTalkDrawer(emp.id);
      document.getElementById("td-new-toggle").checked = true;
      document.getElementById("td-new-fields").classList.remove("hidden");
      document.getElementById("td-new-title").value = c.title;
      document.getElementById("td-input").value = c.prompt;
    };
  });

  // 4. Team HR tab
  const tWrap = document.getElementById("tab-team");
  tWrap.innerHTML = `<div class="card-grid">` + state.employees.map((e) => `
    <div class="card">
      <h3>${escapeHtml(e.name)} — ${escapeHtml(e.title)}</h3>
      <div class="card-meta">
        <span class="badge-dept">${escapeHtml(e.department)}</span>
        <span class="badge-dept">${escapeHtml(e.model_id)}</span>
        <span>${escapeHtml(STATUS_LABELS[e.status] || e.status)}</span>
      </div>
      <p>${escapeHtml(e.personality)}</p>
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-talk="${escapeHtml(e.id)}">Porozmawiaj</button>
        <button class="btn btn-danger btn-sm" data-fire="${escapeHtml(e.id)}">Zwolnij</button>
      </div>
    </div>
  `).join("") + `</div>`;
  tWrap.querySelectorAll("[data-talk]").forEach((btn) => {
    btn.onclick = () => {
      document.getElementById("showroom-modal").classList.add("hidden");
      openTalkDrawer(btn.dataset.talk);
    };
  });
  tWrap.querySelectorAll("[data-fire]").forEach((btn) => {
    btn.onclick = () => promptFireEmployee(btn.dataset.fire);
  });
}

function promptFireEmployee(empId) {
  const emp = state?.employees?.find((e) => e.id === empId);
  if (!emp) return;
  world.releasePointer();
  pendingFireEmpId = empId;
  document.getElementById("fire-modal-title").textContent = `Zwolnić ${emp.name}?`;
  document.getElementById("fire-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
}

function openPreviewModal(title, url) {
  world.releasePointer();
  document.getElementById("preview-title").textContent = title;
  document.getElementById("preview-newtab").href = url;
  document.getElementById("preview-iframe").src = url;
  document.getElementById("preview-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
}

function closeAllModals() {
  closeTalkDrawer();
  document.getElementById("hire-modal").classList.add("hidden");
  document.getElementById("showroom-modal").classList.add("hidden");
  document.getElementById("preview-modal").classList.add("hidden");
  document.getElementById("help-modal").classList.add("hidden");
  document.getElementById("fire-modal").classList.add("hidden");
  syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
}

async function refreshState() {
  try {
    const prevEmployees = new Map((state?.employees || []).map((e) => [e.id, e.status]));
    state = await apiGet("/api/state");
    for (const emp of state.employees) {
      const prev = prevEmployees.get(emp.id);
      if (prev && prev !== "done" && emp.status === "done") {
        toast(`${emp.name} skończył(a) zadanie! Podejdź do biurka.`, "ok");
        playSfx("done");
      }
    }
    updateHud();
    world.syncState(state);
    if (activeEmpId) {
      const emp = state.employees.find((e) => e.id === activeEmpId);
      if (emp) renderTalkDrawer(emp);
      else closeTalkDrawer();
    }
    if (!document.getElementById("showroom-modal").classList.contains("hidden")) {
      renderShowroom();
    }
  } catch (err) {
    console.warn("State poll error:", err);
  }
}

// UI event bindings
document.getElementById("btn-showroom").onclick = () => openShowroomModal("projects");
document.getElementById("btn-add-desk").onclick = () => openShowroomModal("desks");
document.getElementById("btn-hire").onclick = () => openHireModal();
document.getElementById("btn-camera").onclick = () => {
  const mode = world.toggleCameraMode();
  world.callbacks.onCameraChanged(mode);
};
document.getElementById("btn-sound").onclick = () => {
  soundOn = !soundOn;
  document.getElementById("btn-sound").textContent = `Dźwięk: ${soundOn ? "ON" : "OFF"}`;
};
document.getElementById("btn-help").onclick = () => {
  world.releasePointer();
  document.getElementById("help-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
};

document.querySelectorAll(".room-chip").forEach((b) => {
  b.onclick = () => {
    world.teleportBossToRoom(b.dataset.room);
    playSfx("click");
  };
});

document.getElementById("td-close").onclick = closeTalkDrawer;
document.getElementById("td-new-toggle").onchange = (e) => {
  document.getElementById("td-new-fields").classList.toggle("hidden", !e.target.checked);
};
document.getElementById("td-project").onchange = () => {
  const emp = state?.employees?.find((e) => e.id === activeEmpId);
  if (emp) renderTalkProjectActions(emp);
};
document.getElementById("td-model").onchange = async (e) => {
  if (!activeEmpId) return;
  try {
    const res = await apiPost(`/api/employees/${encodeURIComponent(activeEmpId)}/model`, { model_id: e.target.value });
    toast(res.message, "ok");
    await refreshState();
  } catch (err) {
    toast(err.message, "error");
  }
};
document.getElementById("td-fire").onclick = () => {
  if (activeEmpId) promptFireEmployee(activeEmpId);
};
document.querySelectorAll("#td-chips .chip").forEach((c) => {
  c.onclick = () => {
    document.getElementById("td-input").value = c.dataset.text;
    document.getElementById("td-input").focus();
  };
});
document.getElementById("td-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    document.getElementById("td-form").requestSubmit();
  }
});
document.getElementById("td-form").onsubmit = async (e) => {
  e.preventDefault();
  if (!activeEmpId) return;
  const input = document.getElementById("td-input");
  const msg = input.value.trim();
  if (!msg) return;
  const isNew = document.getElementById("td-new-toggle").checked;
  const payload = {
    message: msg,
    project_slug: isNew ? "" : document.getElementById("td-project").value,
    project_title: isNew ? document.getElementById("td-new-title").value.trim() : "",
    native_stack: document.getElementById("td-native-stack").value,
    is_new_project: isNew,
  };
  try {
    const res = await apiPost(`/api/employees/${encodeURIComponent(activeEmpId)}/talk`, payload);
    input.value = "";
    document.getElementById("td-new-toggle").checked = false;
    document.getElementById("td-new-fields").classList.add("hidden");
    toast(res.message, "ok");
    playSfx("send");
    await refreshState();
  } catch (err) {
    toast(err.message, "error");
  }
};

document.getElementById("hire-close").onclick = () => closeAllModals();
document.getElementById("hire-cancel").onclick = () => closeAllModals();
document.getElementById("hire-form").onsubmit = async (e) => {
  e.preventDefault();
  const payload = {
    name: document.getElementById("hire-name").value.trim(),
    title: document.getElementById("hire-title").value.trim(),
    desk_id: document.getElementById("hire-desk").value,
    model_id: document.getElementById("hire-model").value,
    avatar_color: document.getElementById("hire-skin").value,
    shirt_color: document.getElementById("hire-shirt").value,
    personality: document.getElementById("hire-personality").value.trim(),
  };
  try {
    const res = await apiPost("/api/employees/hire", payload);
    closeAllModals();
    document.getElementById("hire-form").reset();
    toast(res.message, "ok");
    playSfx("done");
    await refreshState();
  } catch (err) {
    toast(err.message, "error");
  }
};

document.getElementById("showroom-close").onclick = () => closeAllModals();
document.querySelectorAll(".tab").forEach((b) => {
  b.onclick = () => switchTab(b.dataset.tab);
});

document.getElementById("preview-close").onclick = () => {
  document.getElementById("preview-iframe").src = "about:blank";
  closeAllModals();
};
document.getElementById("help-close").onclick = () => closeAllModals();

document.getElementById("fire-close").onclick = () => closeAllModals();
document.getElementById("fire-cancel").onclick = () => closeAllModals();
document.getElementById("fire-confirm").onclick = async () => {
  if (!pendingFireEmpId) return;
  try {
    const res = await apiPost(`/api/employees/${encodeURIComponent(pendingFireEmpId)}/fire`, {});
    closeAllModals();
    pendingFireEmpId = null;
    toast(res.message, "ok");
    playSfx("fire");
    await refreshState();
  } catch (err) {
    toast(err.message, "error");
  }
};

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && isAnyOverlayOpen()) {
    closeAllModals();
  }
});

// Boot
(async function init() {
  try {
    models = await apiGet("/api/models");
  } catch (err) {
    toast("Nie udało się pobrać listy modeli Antigravity.", "error");
  }
  await refreshState();
  syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
  setInterval(refreshState, 2000);
})();
