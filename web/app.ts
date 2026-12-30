import { OfficeWorld3D } from "./world3d.js";
import type { ApiOk, CameraMode, CompanyState, Employee, ModelOption } from "./types.js";

type SfxKind = "send" | "done" | "fire" | "click";
type ToastKind = "info" | "ok" | "error";
type ShowroomTab = "desks" | "projects" | "contracts" | "team";

const STATUS_LABELS: Record<string, string> = {
  idle: "Bezczynny",
  thinking: "Myśli i planuje…",
  coding: "Pisze kod…",
  terminal: "Kompiluje / testuje…",
  research: "Analizuje pliki…",
  done: "Gotowe!",
  error: "Błąd",
  firing: "Zwalniany…",
};

const CAT_LABELS: Record<string, string> = {
  web: "Strona WWW",
  "web-games": "Gra Web (Browser)",
  "native-games": "Natywna Gra Desktop",
};

const ROOM_CAPACITIES: Record<string, number> = {
  ceo: 4,
  web: 7,
  "web-games": 7,
  "native-games": 6,
  qa: 7,
};

const CAMERA_LABELS: Record<CameraMode, string> = {
  fpp: "FPP",
  tpp: "TPP",
  top: "Góra",
};

function getEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing DOM element: #${id}`);
  return el as T;
}

let state: CompanyState | null = null;
let models: ModelOption[] = [];
let activeEmpId: string | null = null;
let pendingFireEmpId: string | null = null;
let pendingExitConfirm = false;
let serverStopped = false;
let soundOn = true;
let audioCtx: AudioContext | null = null;

function playSfx(kind: SfxKind): void {
  if (!soundOn) return;
  try {
    if (!audioCtx) {
      const AudioCtxCtor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return;
      audioCtx = new AudioCtxCtor();
    }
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
  } catch {
    // Ignore audio context autoplay errors
  }
}

function toast(text: string, type: ToastKind = "info"): void {
  const wrap = getEl("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = text;
  wrap.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function escapeHtml(s: string | undefined | null): string {
  const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };
  return String(s || "").replace(/[&<>"']/g, (ch) => map[ch] || ch);
}

async function apiGet<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return (await r.json()) as T;
}

async function apiPost<T extends ApiOk = ApiOk>(url: string, body: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await r.json().catch(() => ({ ok: false, message: "Błąd odpowiedzi serwera" }))) as T;
  if (!r.ok) throw new Error(data.message || `HTTP ${r.status}`);
  return data;
}

function isAnyOverlayOpen(): boolean {
  return (
    !getEl("talk-drawer").classList.contains("hidden") ||
    !getEl("hire-modal").classList.contains("hidden") ||
    !getEl("showroom-modal").classList.contains("hidden") ||
    !getEl("preview-modal").classList.contains("hidden") ||
    !getEl("help-modal").classList.contains("hidden") ||
    !getEl("fire-modal").classList.contains("hidden")
  );
}

function syncCrosshairVisibility(mode: CameraMode, hasTarget: boolean): void {
  const ch = document.getElementById("fpp-crosshair");
  if (!ch) return;
  ch.classList.toggle("hidden", mode !== "fpp" || isAnyOverlayOpen());
  ch.classList.toggle("active-target", hasTarget);
}

let world: OfficeWorld3D | null = null;
world = new OfficeWorld3D(
  getEl("canvas-wrap"),
  getEl("labels-layer"),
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
    onExitOffice: () => promptExitOffice(),
    onPointerLockChanged: (locked) => {
      const sub = getEl("hud-sub");
      const mode = world ? world.cameraMode : "fpp";
      if (mode === "fpp") {
        sub.textContent = locked
          ? "Tryb FPP aktywny • WASD ruch • E/Klik interakcja • Esc kursor"
          : "Tryb FPP • Kliknij w ekran aby rozglądać się myszką";
      }
    },
    onCameraChanged: (mode) => {
      getEl("btn-camera").textContent = `Kamera: ${CAMERA_LABELS[mode] || mode}`;
      const sub = getEl("hud-sub");
      sub.textContent =
        mode === "fpp"
          ? "Tryb FPP • Kliknij w ekran aby rozglądać się myszką"
          : mode === "tpp"
          ? "Widok TPP zza pleców Szefa • WASD + mysz"
          : "Widok taktyczny z góry • Kliknij podłogę lub biurko";
      syncCrosshairVisibility(mode, !!world?.nearbyTarget);
    },
    onNearbyTarget: (target) => {
      const el = getEl("interact-prompt");
      const mode = world ? world.cameraMode : "fpp";
      syncCrosshairVisibility(mode, !!target);
      if (!target || isAnyOverlayOpen()) {
        el.classList.add("hidden");
        return;
      }
      getEl("interact-text").textContent = target.label;
      el.classList.remove("hidden");
      el.onclick = () => world?.triggerTarget(target);
    },
  }
);

function populateModelSelect(sel: HTMLSelectElement, selectedId: string): void {
  sel.innerHTML = models
    .map(
      (m) =>
        `<option value="${escapeHtml(m.id)}" ${m.id === selectedId ? "selected" : ""}>${escapeHtml(m.label)} — ${escapeHtml(m.role_hint)}</option>`
    )
    .join("");
}

function updateHud(): void {
  if (!state) return;
  const pill = getEl("agy-pill");
  const txt = getEl("agy-text");
  pill.classList.toggle("online", state.antigravity_connected);
  pill.classList.toggle("offline", !state.antigravity_connected);
  txt.textContent = state.antigravity_connected ? "Antigravity LIVE" : "Offline (uruchom z Antigravity)";

  getEl("stat-rep").textContent = String(state.reputation);
  getEl("stat-team").textContent = `${state.employees.length}/${state.desks.length}`;
  const active = state.employees.filter((e) => ["thinking", "coding", "terminal", "research"].includes(e.status)).length;
  getEl("stat-active").textContent = String(active);
  getEl("stat-projects").textContent = String(state.projects.length);
  getEl("tab-proj-count").textContent = String(state.projects.length);
  getEl("tab-desk-count").textContent = String(state.desks.length);
}

function openTalkDrawer(empId: string): void {
  const emp = state?.employees?.find((e) => e.id === empId);
  if (!emp || !world) return;
  world.releasePointer();
  activeEmpId = empId;
  world.setActiveTalkEmployee(empId);
  playSfx("click");
  renderTalkDrawer(emp);
  getEl("talk-drawer").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  getEl<HTMLTextAreaElement>("td-input").focus();
}

function closeTalkDrawer(): void {
  activeEmpId = null;
  if (!world) return;
  world.setActiveTalkEmployee(null);
  getEl("talk-drawer").classList.add("hidden");
  syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
}

function renderTalkDrawer(emp: Employee): void {
  if (!state) return;
  const avatar = getEl("td-avatar");
  avatar.textContent = emp.name[0]?.toUpperCase() || "?";
  avatar.style.background = emp.shirt_color || "#3b82f6";
  getEl("td-name").textContent = emp.name;
  getEl("td-title").textContent = emp.title;
  getEl("td-dept").textContent = emp.department;
  getEl("td-status").textContent = STATUS_LABELS[emp.status] || emp.status;
  getEl("td-stats").textContent = `${emp.total_steps} kroków • ${emp.total_input_tokens + emp.total_output_tokens} tok`;

  populateModelSelect(getEl<HTMLSelectElement>("td-model"), emp.model_id);

  const projSel = getEl<HTMLSelectElement>("td-project");
  const prevVal = projSel.dataset.empId === emp.id ? projSel.value : emp.active_project_slug;
  projSel.dataset.empId = emp.id;
  const opts = [`<option value="">(Automatyczny / wybierz)</option>`];
  for (const p of state.projects) {
    opts.push(
      `<option value="${escapeHtml(p.slug)}" data-cat="${escapeHtml(p.category)}" ${p.slug === prevVal ? "selected" : ""}>[${escapeHtml(p.category)}] ${escapeHtml(p.title)}</option>`
    );
  }
  projSel.innerHTML = opts.join("");

  const isNative = emp.department === "native-games";
  getEl("td-native-stack").classList.toggle("hidden", !isNative);

  // Room team info for Lead + Subagents mode
  const roomTeam = state.employees.filter((e) => e.room_id === emp.room_id);
  const teamInfo = getEl("td-team-info");
  if (roomTeam.length >= 2) {
    teamInfo.textContent = `${roomTeam.length} os. w pokoju (subagenci gotowi)`;
  } else {
    teamInfo.textContent = "1 os. w pokoju — dodaj biurko i zatrudnij zespół";
  }

  renderTalkProjectActions(emp);

  const chat = getEl("td-chat");
  const wasAtBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 60;
  chat.innerHTML = emp.chat
    .map((t) => {
      const who = t.sender === "boss" ? "Ty (Szef)" : t.sender === "employee" ? emp.name : "System";
      const link = t.conversation_id
        ? `<a href="conversation://${escapeHtml(t.conversation_id)}" title="Otwórz wątek w Antigravity">Wątek ↗</a>`
        : "";
      return `
      <div class="chat-msg ${escapeHtml(t.sender)}">
        <div class="chat-msg-head"><span>${escapeHtml(who)}</span>${link}</div>
        <div>${escapeHtml(t.text)}</div>
      </div>
    `;
    })
    .join("");
  if (wasAtBottom) chat.scrollTop = chat.scrollHeight;
}

function renderTalkProjectActions(emp: Employee): void {
  if (!state) return;
  const wrap = getEl("td-project-actions");
  const slug = getEl<HTMLSelectElement>("td-project").value || emp.active_project_slug;
  const proj = state.projects.find((p) => p.slug === slug);
  if (!proj) {
    wrap.innerHTML = "";
    return;
  }
  const btns: string[] = [];
  if (proj.category === "native-games") {
    if (proj.has_run_sh) {
      btns.push(`<button class="btn btn-green btn-sm" data-launch="${escapeHtml(proj.slug)}">▶ Uruchom natywną grę na pulpicie</button>`);
    } else {
      btns.push(`<span class="tiny-meta">Brak run.sh — poproś ${escapeHtml(emp.name)} o kompilację i run.sh</span>`);
    }
  } else if (proj.preview_url) {
    btns.push(
      `<button class="btn btn-gold btn-sm" data-preview="${escapeHtml(proj.preview_url)}" data-ptitle="${escapeHtml(proj.title)}">▶ Podgląd / Zagraj</button>`
    );
  }
  btns.push(`<button class="btn btn-sm" data-qa="${escapeHtml(proj.slug)}" data-cat="${escapeHtml(proj.category)}">Wyślij do QA</button>`);
  wrap.innerHTML = btns.join("");
  bindProjectButtons(wrap);
}

function bindProjectButtons(root: HTMLElement): void {
  root.querySelectorAll<HTMLButtonElement>("[data-preview]").forEach((btn) => {
    btn.onclick = () => openPreviewModal(btn.dataset.ptitle || "Podgląd", btn.dataset.preview || "");
  });
  root.querySelectorAll<HTMLButtonElement>("[data-launch]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/projects/${encodeURIComponent(btn.dataset.launch || "")}/launch`, {
          category: "native-games",
        });
        toast(res.message, "ok");
        playSfx("done");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), "error");
      }
    };
  });
  root.querySelectorAll<HTMLButtonElement>("[data-qa]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/projects/${encodeURIComponent(btn.dataset.qa || "")}/qa`, {
          category: btn.dataset.cat || "web",
        });
        toast(res.message, "ok");
        playSfx("send");
        await refreshState();
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), "error");
      }
    };
  });
}

function openHireModal(preferredDeskId = ""): void {
  if (!state || !world) return;
  world.releasePointer();
  const occupied = new Set(state.employees.map((e) => e.desk_id));
  const vacant = state.desks.filter((d) => !occupied.has(d.id));
  if (vacant.length === 0) {
    toast("Brak wolnych biurek! Otwieram Laptop Szefa, abyś mógł dostawić nowe biurko.", "info");
    openShowroomModal("desks");
    return;
  }
  const deskSel = getEl<HTMLSelectElement>("hire-desk");
  deskSel.innerHTML = vacant
    .map((d) => {
      const room = state!.rooms.find((r) => r.id === d.room_id);
      return `<option value="${escapeHtml(d.id)}" ${d.id === preferredDeskId ? "selected" : ""}>${escapeHtml(d.label)} — ${escapeHtml(room?.name || d.room_id)}</option>`;
    })
    .join("");
  populateModelSelect(getEl<HTMLSelectElement>("hire-model"), "gemini-4-neon-medium");
  getEl("hire-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  getEl<HTMLInputElement>("hire-name").focus();
}

function openShowroomModal(activeTab: ShowroomTab = "desks"): void {
  if (!world) return;
  world.releasePointer();
  renderShowroom();
  getEl("showroom-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
  switchTab(activeTab);
}

function switchTab(name: string): void {
  document.querySelectorAll<HTMLButtonElement>(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll<HTMLElement>(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${name}`));
}

function renderShowroom(): void {
  if (!state) return;
  const currentState = state;

  // 1. Desks & Office Expansion tab
  const dWrap = getEl("tab-desks");
  const prodRooms = currentState.rooms.filter((r) => r.id !== "lounge");
  const countByRoom: Record<string, number> = {};
  for (const d of currentState.desks) countByRoom[d.room_id] = (countByRoom[d.room_id] || 0) + 1;
  const prevRoomSel = dWrap.querySelector<HTMLSelectElement>("#add-desk-room")?.value || "native-games";

  const roomOptions = prodRooms
    .map((r) => {
      const cur = countByRoom[r.id] || 0;
      const cap = ROOM_CAPACITIES[r.id] || 6;
      const full = cur >= cap ? " (PEŁNY)" : "";
      return `<option value="${escapeHtml(r.id)}" ${r.id === prevRoomSel ? "selected" : ""}>${escapeHtml(r.name)} (${cur}/${cap} biurek)${full}</option>`;
    })
    .join("");

  const empByDesk = new Map(currentState.employees.map((e) => [e.desk_id, e]));
  const deskCards = currentState.desks
    .map((d) => {
      const room = currentState.rooms.find((r) => r.id === d.room_id);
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
          ${
            emp
              ? `<button class="btn btn-gold btn-sm" data-talk="${escapeHtml(emp.id)}">Porozmawiaj</button>`
              : `<button class="btn btn-green btn-sm" data-hire-desk="${escapeHtml(d.id)}">Zatrudnij tutaj</button>
                 <button class="btn btn-danger btn-sm" data-remove-desk="${escapeHtml(d.id)}">Usuń biurko</button>`
          }
        </div>
      </div>
    `;
    })
    .join("");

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

  const addDeskForm = dWrap.querySelector<HTMLFormElement>("#add-desk-form");
  if (addDeskForm) {
    addDeskForm.onsubmit = async (ev) => {
      ev.preventDefault();
      const room_id = dWrap.querySelector<HTMLSelectElement>("#add-desk-room")?.value || "web";
      const label = dWrap.querySelector<HTMLInputElement>("#add-desk-label")?.value.trim() || "";
      try {
        const res = await apiPost("/api/desks/add", { room_id, label });
        toast(res.message, "ok");
        playSfx("done");
        await refreshState();
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), "error");
      }
    };
  }
  dWrap.querySelectorAll<HTMLButtonElement>("[data-hire-desk]").forEach((btn) => {
    btn.onclick = () => {
      getEl("showroom-modal").classList.add("hidden");
      openHireModal(btn.dataset.hireDesk || "");
    };
  });
  dWrap.querySelectorAll<HTMLButtonElement>("[data-remove-desk]").forEach((btn) => {
    btn.onclick = async () => {
      try {
        const res = await apiPost(`/api/desks/${encodeURIComponent(btn.dataset.removeDesk || "")}/remove`, {});
        toast(res.message, "ok");
        playSfx("click");
        await refreshState();
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), "error");
      }
    };
  });
  dWrap.querySelectorAll<HTMLButtonElement>("[data-talk]").forEach((btn) => {
    btn.onclick = () => {
      getEl("showroom-modal").classList.add("hidden");
      openTalkDrawer(btn.dataset.talk || "");
    };
  });

  // 2. Projects tab
  const projWrap = getEl("tab-projects");
  if (currentState.projects.length === 0) {
    projWrap.innerHTML = `<p class="help-note">Brak jeszcze gotowych projektów. Podejdź do pracownika w biurze albo wybierz kontrakt z zakładki <strong>Tablica Kontraktów</strong>!</p>`;
  } else {
    projWrap.innerHTML =
      `<div class="card-grid">` +
      currentState.projects
        .map(
          (p) => `
      <div class="card">
        <h3>${escapeHtml(p.title)}</h3>
        <div class="card-meta">
          <span class="badge-dept">${escapeHtml(CAT_LABELS[p.category] || p.category)}</span>
          ${p.native_stack ? `<span class="badge-dept">${escapeHtml(p.native_stack)}</span>` : ""}
          <span>${p.files.length} plików</span>
        </div>
        <p>${escapeHtml(p.path)}</p>
        <div class="card-actions">
          ${
            p.category === "native-games"
              ? p.has_run_sh
                ? `<button class="btn btn-green btn-sm" data-launch="${escapeHtml(p.slug)}">▶ Uruchom na pulpicie</button>`
                : `<span class="tiny-meta">Brak run.sh</span>`
              : p.preview_url
              ? `<button class="btn btn-gold btn-sm" data-preview="${escapeHtml(p.preview_url)}" data-ptitle="${escapeHtml(p.title)}">▶ Podgląd / Zagraj</button>`
              : `<span class="tiny-meta">Brak index.html</span>`
          }
          <button class="btn btn-sm" data-qa="${escapeHtml(p.slug)}" data-cat="${escapeHtml(p.category)}">QA</button>
        </div>
      </div>
    `
        )
        .join("") +
      `</div>`;
    bindProjectButtons(projWrap);
  }

  function findBestLeadInDept(dept: string): Employee | null {
    const inDept = currentState.employees.filter((e) => e.department === dept);
    const pool = inDept.length > 0 ? inDept : currentState.employees;
    if (pool.length === 0) return null;
    const rank = (m: string | undefined): number => {
      if (!m) return 0;
      if (m.includes("orchestrator")) return 100;
      if (m.includes("neon")) return 80;
      if (m.includes("carbon")) return 60;
      if (m.includes("helium")) return 40;
      return 20;
    };
    return [...pool].sort((a, b) => rank(b.model_id) - rank(a.model_id))[0] || null;
  }

  // 3. Contracts tab
  const cWrap = getEl("tab-contracts");
  cWrap.innerHTML =
    `<div class="card-grid">` +
    currentState.contracts
      .map(
        (c) => `
    <div class="card">
      <h3>${escapeHtml(c.title)}</h3>
      <div class="card-meta">
        <span class="badge-dept">${escapeHtml(CAT_LABELS[c.category] || c.category)}</span>
      </div>
      <p>${escapeHtml(c.prompt)}</p>
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-contract="${escapeHtml(c.id)}">Przydziel 1 osobie</button>
        <button class="btn btn-green btn-sm" data-contract-team="${escapeHtml(c.id)}">👥 Zleć Zespołowi</button>
      </div>
    </div>
  `
      )
      .join("") +
    `</div>`;
  cWrap.querySelectorAll<HTMLButtonElement>("[data-contract]").forEach((btn) => {
    btn.onclick = () => {
      const c = currentState.contracts.find((x) => x.id === btn.dataset.contract);
      if (!c) return;
      const emp = findBestLeadInDept(c.department);
      if (!emp) {
        toast("Brak pracowników w tym dziale — zatrudnij kogoś!", "error");
        return;
      }
      getEl("showroom-modal").classList.add("hidden");
      openTalkDrawer(emp.id);
      getEl<HTMLInputElement>("td-team-toggle").checked = false;
      getEl<HTMLInputElement>("td-new-toggle").checked = true;
      getEl("td-new-fields").classList.remove("hidden");
      getEl<HTMLInputElement>("td-new-title").value = c.title;
      getEl<HTMLTextAreaElement>("td-input").value = c.prompt;
    };
  });
  cWrap.querySelectorAll<HTMLButtonElement>("[data-contract-team]").forEach((btn) => {
    btn.onclick = () => {
      const c = currentState.contracts.find((x) => x.id === btn.dataset.contractTeam);
      if (!c) return;
      const lead = findBestLeadInDept(c.department);
      if (!lead) {
        toast("Brak pracowników w tym dziale — zatrudnij zespół!", "error");
        return;
      }
      getEl("showroom-modal").classList.add("hidden");
      openTalkDrawer(lead.id);
      getEl<HTMLInputElement>("td-team-toggle").checked = true;
      getEl<HTMLInputElement>("td-new-toggle").checked = true;
      getEl("td-new-fields").classList.remove("hidden");
      getEl<HTMLInputElement>("td-new-title").value = c.title;
      getEl<HTMLTextAreaElement>("td-input").value = c.prompt;
    };
  });

  // 4. Team HR tab
  const tWrap = getEl("tab-team");
  const deptRooms = currentState.rooms.filter((r) => r.id !== "lounge");
  const quickTeamBtns = deptRooms
    .map((r) => {
      const members = currentState.employees.filter((e) => e.room_id === r.id);
      const label = `${r.name}: ${members.length} os.`;
      return members.length > 0
        ? `<button class="btn btn-sm ${members.length >= 2 ? "btn-green" : ""}" data-room-team="${escapeHtml(r.id)}">👥 ${escapeHtml(label)}</button>`
        : `<button class="btn btn-sm" data-room-grow="${escapeHtml(r.id)}">+ ${escapeHtml(r.name)} (0 os.)</button>`;
    })
    .join("");
  tWrap.innerHTML =
    `<div class="room-team-bar">
      <div class="bar-title">🚀 Szybkie zlecenie zespołowe dla pokoju (Lead + Subagenci)</div>
      ${quickTeamBtns}
    </div>
    <div class="card-grid">` +
    currentState.employees
      .map(
        (e) => `
    <div class="card">
      <h3>${escapeHtml(e.name)} — ${escapeHtml(e.title)}</h3>
      <div class="card-meta">
        <span class="badge-dept">${escapeHtml(e.department)}</span>
        <span class="badge-dept">${escapeHtml(e.model_id)}</span>
        ${
          e.team_role === "lead"
            ? `<span class="badge-dept" style="color:#fde047">LEAD</span>`
            : e.team_role === "member"
            ? `<span class="badge-dept" style="color:#6ee7b7">SUBAGENT</span>`
            : ""
        }
        <span>${escapeHtml(STATUS_LABELS[e.status] || e.status)}</span>
      </div>
      <p>${escapeHtml(e.personality)}</p>
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-talk="${escapeHtml(e.id)}">Porozmawiaj</button>
        <button class="btn btn-danger btn-sm" data-fire="${escapeHtml(e.id)}">Zwolnij</button>
      </div>
    </div>
  `
      )
      .join("") +
    `</div>`;
  tWrap.querySelectorAll<HTMLButtonElement>("[data-room-team]").forEach((btn) => {
    btn.onclick = () => {
      const lead = findBestLeadInDept(btn.dataset.roomTeam || "");
      if (!lead) return;
      getEl("showroom-modal").classList.add("hidden");
      openTalkDrawer(lead.id);
      getEl<HTMLInputElement>("td-team-toggle").checked = true;
    };
  });
  tWrap.querySelectorAll<HTMLButtonElement>("[data-room-grow]").forEach((btn) => {
    btn.onclick = () => switchTab("desks");
  });
  tWrap.querySelectorAll<HTMLButtonElement>("[data-talk]").forEach((btn) => {
    btn.onclick = () => {
      getEl("showroom-modal").classList.add("hidden");
      openTalkDrawer(btn.dataset.talk || "");
    };
  });
  tWrap.querySelectorAll<HTMLButtonElement>("[data-fire]").forEach((btn) => {
    btn.onclick = () => promptFireEmployee(btn.dataset.fire || "");
  });
}

function promptFireEmployee(empId: string): void {
  const emp = state?.employees?.find((e) => e.id === empId);
  if (!emp || !world) return;
  world.releasePointer();
  pendingExitConfirm = false;
  pendingFireEmpId = empId;
  getEl("fire-modal-title").textContent = `Zwolnić ${emp.name}?`;
  getEl("fire-modal-desc").textContent =
    "Pracownik spakuje rzeczy do kartonu, wyjdzie głównymi drzwiami z biura, a jego wątki w Antigravity zostaną zarchiwizowane. Pliki projektów na dysku pozostaną bezpieczne.";
  getEl("fire-cancel").textContent = "Zostaw w zespole";
  getEl("fire-confirm").textContent = "Tak, zwolnij";
  getEl("fire-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
}

function promptExitOffice(): void {
  if (!world || serverStopped) return;
  world.releasePointer();
  pendingFireEmpId = null;
  pendingExitConfirm = true;
  getEl("fire-modal-title").textContent = "Wyjść z biura i wyłączyć serwis?";
  getEl("fire-modal-desc").textContent =
    "Stan firmy zostanie zapisany do data/company.json, a serwer Agents Company 3D zakończy działanie.";
  getEl("fire-cancel").textContent = "Zostań w biurze";
  getEl("fire-confirm").textContent = "Wyjdź i wyłącz";
  getEl("fire-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
}

function openPreviewModal(title: string, url: string): void {
  if (!world) return;
  world.releasePointer();
  getEl("preview-title").textContent = title;
  getEl<HTMLAnchorElement>("preview-newtab").href = url;
  getEl<HTMLIFrameElement>("preview-iframe").src = url;
  getEl("preview-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
}

function closeAllModals(): void {
  closeTalkDrawer();
  getEl("hire-modal").classList.add("hidden");
  getEl("showroom-modal").classList.add("hidden");
  getEl("preview-modal").classList.add("hidden");
  getEl("help-modal").classList.add("hidden");
  getEl("fire-modal").classList.add("hidden");
  if (world) {
    syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
  }
}

async function refreshState(): Promise<void> {
  if (serverStopped) return;
  try {
    const prevEmployees = new Map((state?.employees || []).map((e) => [e.id, e.status]));
    state = await apiGet<CompanyState>("/api/state");
    for (const emp of state.employees) {
      const prev = prevEmployees.get(emp.id);
      if (prev && prev !== "done" && emp.status === "done") {
        toast(`${emp.name} skończył(a) zadanie! Podejdź do biurka.`, "ok");
        playSfx("done");
      }
    }
    updateHud();
    world?.syncState(state);
    if (activeEmpId) {
      const emp = state.employees.find((e) => e.id === activeEmpId);
      if (emp) renderTalkDrawer(emp);
      else closeTalkDrawer();
    }
    if (!getEl("showroom-modal").classList.contains("hidden")) {
      renderShowroom();
    }
  } catch (err) {
    console.warn("State poll error:", err);
  }
}

// UI event bindings
getEl("btn-showroom").onclick = () => openShowroomModal("projects");
getEl("btn-add-desk").onclick = () => openShowroomModal("desks");
getEl("btn-hire").onclick = () => openHireModal();
getEl("btn-camera").onclick = () => {
  if (!world) return;
  const mode = world.toggleCameraMode();
  world.callbacks.onCameraChanged?.(mode);
};
getEl("btn-sound").onclick = () => {
  soundOn = !soundOn;
  getEl("btn-sound").textContent = `Dźwięk: ${soundOn ? "ON" : "OFF"}`;
};
getEl("btn-help").onclick = () => {
  if (!world) return;
  world.releasePointer();
  getEl("help-modal").classList.remove("hidden");
  syncCrosshairVisibility(world.cameraMode, false);
};

document.querySelectorAll<HTMLButtonElement>(".room-chip").forEach((b) => {
  b.onclick = () => {
    world?.teleportBossToRoom(b.dataset.room || "");
    playSfx("click");
  };
});

getEl("td-close").onclick = closeTalkDrawer;
getEl<HTMLInputElement>("td-new-toggle").onchange = (e) => {
  const checked = (e.target as HTMLInputElement).checked;
  getEl("td-new-fields").classList.toggle("hidden", !checked);
};
getEl<HTMLSelectElement>("td-project").onchange = () => {
  const emp = state?.employees?.find((e) => e.id === activeEmpId);
  if (emp) renderTalkProjectActions(emp);
};
getEl<HTMLSelectElement>("td-model").onchange = async (e) => {
  if (!activeEmpId) return;
  try {
    const model_id = (e.target as HTMLSelectElement).value;
    const res = await apiPost(`/api/employees/${encodeURIComponent(activeEmpId)}/model`, { model_id });
    toast(res.message, "ok");
    await refreshState();
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error");
  }
};
getEl("td-fire").onclick = () => {
  if (activeEmpId) promptFireEmployee(activeEmpId);
};
document.querySelectorAll<HTMLButtonElement>("#td-chips .chip").forEach((c) => {
  c.onclick = () => {
    const input = getEl<HTMLTextAreaElement>("td-input");
    input.value = c.dataset.text || "";
    input.focus();
  };
});
getEl<HTMLTextAreaElement>("td-input").addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    getEl<HTMLFormElement>("td-form").requestSubmit();
  }
});
getEl<HTMLFormElement>("td-form").onsubmit = async (e) => {
  e.preventDefault();
  if (!activeEmpId) return;
  const input = getEl<HTMLTextAreaElement>("td-input");
  const msg = input.value.trim();
  if (!msg) return;
  const isNew = getEl<HTMLInputElement>("td-new-toggle").checked;
  const teamMode = getEl<HTMLInputElement>("td-team-toggle").checked;
  const payload = {
    message: msg,
    project_slug: isNew ? "" : getEl<HTMLSelectElement>("td-project").value,
    project_title: isNew ? getEl<HTMLInputElement>("td-new-title").value.trim() : "",
    native_stack: getEl<HTMLSelectElement>("td-native-stack").value,
    is_new_project: isNew,
    team_mode: teamMode,
  };
  try {
    const res = await apiPost(`/api/employees/${encodeURIComponent(activeEmpId)}/talk`, payload);
    input.value = "";
    getEl<HTMLInputElement>("td-new-toggle").checked = false;
    getEl("td-new-fields").classList.add("hidden");
    toast(res.message, "ok");
    playSfx("send");
    await refreshState();
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error");
  }
};

getEl("hire-close").onclick = () => closeAllModals();
getEl("hire-cancel").onclick = () => closeAllModals();
getEl<HTMLFormElement>("hire-form").onsubmit = async (e) => {
  e.preventDefault();
  const payload = {
    name: getEl<HTMLInputElement>("hire-name").value.trim(),
    title: getEl<HTMLInputElement>("hire-title").value.trim(),
    desk_id: getEl<HTMLSelectElement>("hire-desk").value,
    model_id: getEl<HTMLSelectElement>("hire-model").value,
    avatar_color: getEl<HTMLInputElement>("hire-skin").value,
    shirt_color: getEl<HTMLInputElement>("hire-shirt").value,
    personality: getEl<HTMLInputElement>("hire-personality").value.trim(),
  };
  try {
    const res = await apiPost("/api/employees/hire", payload);
    closeAllModals();
    getEl<HTMLFormElement>("hire-form").reset();
    toast(res.message, "ok");
    playSfx("done");
    await refreshState();
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error");
  }
};

getEl("showroom-close").onclick = () => closeAllModals();
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((b) => {
  b.onclick = () => switchTab(b.dataset.tab || "desks");
});

getEl("preview-close").onclick = () => {
  getEl<HTMLIFrameElement>("preview-iframe").src = "about:blank";
  closeAllModals();
};
getEl("help-close").onclick = () => closeAllModals();

getEl("fire-close").onclick = () => {
  pendingExitConfirm = false;
  closeAllModals();
};
getEl("fire-cancel").onclick = () => {
  pendingExitConfirm = false;
  closeAllModals();
};
getEl("fire-confirm").onclick = async () => {
  if (pendingExitConfirm) {
    pendingExitConfirm = false;
    try {
      const res = await apiPost("/api/shutdown", {});
      serverStopped = true;
      closeAllModals();
      toast(res.message, "ok");
      playSfx("fire");
      const pill = getEl("agy-pill");
      pill.classList.remove("online");
      pill.classList.add("offline");
      getEl("agy-text").textContent = "Serwis wyłączony";
      getEl("hud-sub").textContent = "Biuro zamknięte — uruchom ponownie przez ./run_company.sh";
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    }
    return;
  }
  if (!pendingFireEmpId) return;
  try {
    const res = await apiPost(`/api/employees/${encodeURIComponent(pendingFireEmpId)}/fire`, {});
    closeAllModals();
    pendingFireEmpId = null;
    toast(res.message, "ok");
    playSfx("fire");
    await refreshState();
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), "error");
  }
};

window.addEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key === "Escape" && isAnyOverlayOpen()) {
    closeAllModals();
  }
});

// Boot
(async function init(): Promise<void> {
  try {
    models = await apiGet<ModelOption[]>("/api/models");
  } catch {
    toast("Nie udało się pobrać listy modeli Antigravity.", "error");
  }
  await refreshState();
  if (world) {
    syncCrosshairVisibility(world.cameraMode, !!world.nearbyTarget);
  }
  setInterval(refreshState, 2000);
})();
