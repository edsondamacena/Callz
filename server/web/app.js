"use strict";

const LK = window.LivekitClient;
const { Room, RoomEvent, Track, DisconnectReason } = LK;
// The live's player can move into its own pop-up window (Document Picture-in-
// Picture): lookups fall back to that window's page.
const popup = { win: null, frame: null };
const $ = (s) => document.querySelector(s) || popup.win?.document.querySelector(s);

// ---------- icons (stroke paths, 24x24) ----------
const ICONS = {
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
  micOff: '<path d="M2 2l20 20M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.7"/><path d="M17 16.9A7 7 0 0 1 5 12v-2m14 0v2c0 .8-.1 1.5-.4 2.2M12 19v3"/>',
  head: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  headOff: '<path d="M2 2l20 20"/><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7c0-2.3.9-4.4 2.3-6M8.3 3.9A9 9 0 0 1 21 12v5"/>',
  screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  screenOff: '<path d="M2 2l20 20M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-1.2 1.8M17 17H4a2 2 0 0 1-2-2V5c0-.7.4-1.3.9-1.7M8 21h8M12 17v4"/>',
  leave: '<path d="M10.7 13.3a16 16 0 0 0 3.4 2.6l1.3-1.3a2 2 0 0 1 2.1-.4c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 4.2 2 2 0 0 1 5.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.4 2.1L9 9.7M22 2 2 22"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  volOff: '<path d="M11 5 6 9H2v6h4l5 4V5zM22 9l-6 6M16 9l6 6"/>',
  vol: '<path d="M11 5 6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  dots: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  crown: '<path d="m2 18 2-11 5 5 3-7 3 7 5-5 2 11z"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  zoomIn: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
  zoomOut: '<path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/>',
  full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  eye: '<path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a18 18 0 0 1-2.2 3.2M6.6 6.6A18 18 0 0 0 2 12s3 8 10 8a9.7 9.7 0 0 0 5.4-1.6M2 2l20 20M14.1 14.1a3 3 0 0 1-4.2-4.2"/>',
  fullExit: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
  pip: '<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
  fill: '<path d="M3 9V5a2 2 0 0 1 2-2h4M21 9V5a2 2 0 0 0-2-2h-4M3 15v4a2 2 0 0 0 2 2h4M21 15v4a2 2 0 0 1-2 2h-4"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
  power: '<path d="M12 3v9M6.4 6.4a8 8 0 1 0 11.2 0"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  door: '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01M13 4.56v16.88a.6.6 0 0 1-.8.57L5 19.4V5.6a1 1 0 0 1 .76-.97l6.48-1.65a.6.6 0 0 1 .76.58z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  winMax: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  chevL: '<path d="m15 18-6-6 6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  chevR: '<path d="m9 18 6-6-6-6"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/><circle cx="17" cy="11" r="1"/>',
};
function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" })) s.setAttribute(k, v);
  s.setAttribute("class", "i " + cls);
  s.innerHTML = ICONS[name]; // static strings above, never user data
  return s;
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

const initials = (n) => (n || "?").trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("");
const hue = (s) => ([...(s || "")].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0, 2166136261) % 12) * 30;
function avatar(name, id, dot) {
  const a = el("span", { class: "avatar" }, initials(name), dot ? el("span", { class: "dot " + dot }) : null);
  a.style.background = `hsl(${hue(id || name)} 45% 45%)`;
  return a;
}

function toast(msg, ms = 3200) {
  const t = $("#toast");
  if (t.parentNode !== document.body) document.body.append(t); // also shows on the login screen
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), ms);
}

const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("opencall_" + k)) ?? d; } catch { return d; } },
  set: (k, v) => localStorage.setItem("opencall_" + k, JSON.stringify(v)),
};

// ---------- color themes: see theme.js (loaded in <head>) ----------
const Theme = window.OpenCallTheme;
function setTheme(k) { // kept for older calls: a color name or a base name
  Theme.set(Theme.BASES[k] ? { base: k } : { accent: Theme.COLORS[k] || k });
}

// ---------- state ----------
const S = {
  token: localStorage.getItem("opencall_token"),
  me: null,
  channels: [],
  members: [],
  room: null,
  channel: null,
  micOn: true,
  serverMuted: false,
  deaf: false,
  watching: false,
  sharing: false,
  leavingOnPurpose: false,
  vols: store.get("vols", {}),
  localMuted: store.get("localMuted", {}), // identity -> true: silenced only for me        // identity -> 0..100
  stageVol: store.get("stageVol", 70),
  stageMuted: store.get("stageMuted", false),
};
const mic = { pipeline: null, track: null, busy: false };
// identity -> <video> showing that person's screen inside their tile (tiny, low layer).
const thumbs = new Map();

// ---------- API ----------
async function api(method, path, body) {
  const res = await fetch("api" + path, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(S.token ? { Authorization: "Bearer " + S.token } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && path !== "/login") {
    const why = await res.json().catch(() => ({}));
    await hardLogout();
    // Signed in somewhere else: say so on the login screen.
    if (why.code === "replaced") $("#login-error").textContent = why.error;
    throw new Error(why.error || "Sua sessão expirou. Entre novamente.");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Erro " + res.status), { data, status: res.status });
  return data;
}

// ---------- generic dialog & menu ----------
function dialog(o) {
  const dlg = $("#dlg");
  $("#dlg-title").textContent = o.title;
  $("#dlg-body").replaceChildren(...(o.body ? [].concat(o.body) : []));
  const inputs = [$("#dlg-input"), $("#dlg-input2")];
  [o.input, o.input2].forEach((c, i) => {
    inputs[i].hidden = !c;
    if (c) Object.assign(inputs[i], { type: c.type || "text", value: c.value || "", placeholder: c.placeholder || "", maxLength: c.max || 200, autocomplete: c.autocomplete || "off" });
  });
  const ok = $("#dlg-ok"), cancel = $("#dlg-cancel");
  ok.textContent = o.ok || "OK";
  ok.className = o.danger ? "danger" : "primary";
  ok.hidden = !!o.noOk;
  cancel.textContent = o.cancel || "Cancelar";
  $("#dlg-error").textContent = "";
  return new Promise((resolve) => {
    const done = (v) => { ok.onclick = cancel.onclick = dlg.oncancel = null; dlg.close(); resolve(v); };
    ok.onclick = async (e) => {
      e.preventDefault();
      try { if (o.onOk) await o.onOk(inputs.map((i) => i.value)); done(true); }
      catch (err) { $("#dlg-error").textContent = err.message; }
    };
    cancel.onclick = (e) => { e.preventDefault(); done(false); };
    dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    dlg.showModal();
    if (o.input) inputs[0].select();
  });
}

function popMenu(anchor, items) {
  const m = $("#menu");
  m.replaceChildren(...items.filter(Boolean).map((it) => {
    if (it.head) return el("div", { class: "mhead" }, it.head);
    if (it.sep) return el("hr");
    if (it.node) return it.node;
    return el("button", { class: it.red ? "red" : "", onclick: () => { hideMenu(); it.fn(); } }, it.label);
  }));
  m.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
  m.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4) + "px";
  setTimeout(() => document.addEventListener("pointerdown", outside), 0);
  function outside(e) {
    if (m.contains(e.target)) return;
    document.removeEventListener("pointerdown", outside);
    hideMenu();
  }
}
function hideMenu() { $("#menu").hidden = true; }
// popMenu only needs a rect; for right-clicks that's the cursor position.
const at = (e) => ({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) });

// ---------- rooms & members (polled) ----------
async function refreshState() {
  try {
    const st = await api("GET", "/state");
    S.channels = st.channels;
    S.members = st.members;
    if (!drag.who) renderRooms(); // redrawing would cancel a drag in progress
    renderMembers();
    if (S.room) { renderTiles(); renderWatchOffer(); }
  } catch (e) {
    if (S.me) console.warn(e);
  }
}

function renderRooms() {
  $("#rooms").replaceChildren(...S.channels.map((c) => {
    const active = S.channel && S.channel.id === c.id;
    const live = c.participants.some((p) => p.streaming);
    const row = el("div", { class: "room-row" },
      c.afk ? icon("micOff") : null,
      c.afk ? null : icon("vol"),
      el("span", { class: "name", title: c.owner_name ? "Criada por " + c.owner_name : "" }, c.name),
      c.locked && el("span", { class: "room-lock", title: "Sala com senha" }, icon("lock")),
      live && el("span", { class: "live" }, "AO VIVO"),
      c.can_manage && !c.permanent && el("button", {
        class: "icon-btn more", title: "Opções da sala", "aria-label": "Opções da sala",
        onclick: (e) => { e.stopPropagation(); roomMenu(e.currentTarget, c); },
      }, icon("dots")),
    );
    const people = el("ul", { class: "room-people" },
      c.participants.length ? el("li", { class: "rp-head" }, `Na sala — ${c.participants.length}`) : null,
      c.participants.map((p) =>
      el("li", {
        "data-id": p.identity,
        // Admins drag people between rooms, kanban style.
        draggable: S.me.is_admin ? "true" : null,
        ondragstart: S.me.is_admin ? (e) => {
          drag.who = { identity: p.identity, name: p.name, from: c.id };
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", p.name);
          e.currentTarget.classList.add("dragging");
          document.body.classList.add("drag-on");
        } : null,
        ondragend: (e) => { e.currentTarget.classList.remove("dragging"); endDrag(); },
        oncontextmenu: (e) => {
        e.preventDefault(); e.stopPropagation();
        participantMenu(at(e), { ...p, channelId: c.id });
      } }, avatar(p.name, p.identity), el("span", { class: "nm" }, p.name),
        p.is_admin && icon("crown", "crown"),
        p.streaming && el("span", { class: "live" }, "AO VIVO"),
        stateIcon(voiceState(p.identity, p)))),
      c.participants.length > 4 ? el("li", { class: "rp-more muted" }, `e mais ${c.participants.length - 4} ${c.participants.length - 4 === 1 ? "pessoa" : "pessoas"}`) : null);
    const room = el("li", { class: "room" + (active ? " active" : "") + (c.afk ? " afk" : "") }, row,
      c.afk && el("p", { class: "room-note" }, "Todo mundo que entra fica aqui, mutado, até escolher uma sala."),
      !c.afk && !c.participants.length && el("p", { class: "room-note" }, "Vazia. Entre e chame alguém."),
      faces(c.participants),
      people);
    // The whole card enters the room (its own buttons and drags aside).
    // (a click right after dragging someone is the drop itself: stay where you are)
    room.addEventListener("click", (e) => { if (!e.target.closest("button, input") && Date.now() - drag.endedAt > 400) joinChannel(c); });
    room.tabIndex = 0;
    room.title = active ? "Abrir a sala" : "Entrar em " + c.name;
    room.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === room) { e.preventDefault(); joinChannel(c); } });
    if (S.me.is_admin) {
      room.addEventListener("dragover", (e) => {
        if (!drag.who || drag.who.from === c.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        room.classList.add("drop");
      });
      room.addEventListener("dragleave", (e) => { if (!room.contains(e.relatedTarget)) room.classList.remove("drop"); });
      room.addEventListener("drop", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const who = drag.who;
        endDrag();
        if (!who || who.from === c.id) return;
        await mod("move", { identity: who.identity, to: c.id }, who.from);
        toast(`${who.name} movido para ${c.name}`);
      });
    }
    return room;
  }));
  markSpeakers();
}

// On a card: just the pictures of who is inside; hovering the card lists them.
function faces(list) {
  if (!list.length) return null;
  const max = 6;
  return el("div", { class: "room-faces" },
    el("span", { class: "stack" }, list.slice(0, max).map((p) => {
      const a = avatar(p.name, p.identity);
      a.dataset.id = p.identity;
      return a;
    }), list.length > max ? el("span", { class: "avatar more-n" }, "+" + (list.length - max)) : null),
    el("span", { class: "count" }, list.length === 1 ? "1 pessoa" : list.length + " pessoas"),
    list.some((p) => p.streaming) ? el("span", { class: "live" }, "AO VIVO") : null);
}

// The list that opens over a room card: placed on the screen (not inside the
// scrolling area, which cut it) and opened upwards when there is no room below.
function placeRoomPeople(room) {
  const list = room.querySelector(".room-people");
  if (!list || !list.children.length) return;
  const card = room.getBoundingClientRect();
  const dock = document.querySelector("#controls:not([hidden]), .controls:not([hidden])")?.getBoundingClientRect();
  const floor = Math.min(innerHeight, dock && dock.height ? dock.top : innerHeight) - 10;
  const ceil = (document.querySelector(".topbar")?.getBoundingClientRect().bottom || 0) + 10;
  Object.assign(list.style, { position: "fixed", left: card.left + 6 + "px", width: card.width - 12 + "px",
    right: "auto", top: "auto", bottom: "auto", maxHeight: "none" });
  const want = Math.min(list.scrollHeight, 360);
  const below = floor - (card.bottom + 8), above = card.top - 8 - ceil;
  if (below >= want || below >= above) {
    list.style.top = card.bottom + 8 + "px";
    list.style.maxHeight = Math.max(120, below) + "px";
    list.classList.remove("up");
  } else {
    list.style.bottom = innerHeight - (card.top - 8) + "px";
    list.style.maxHeight = Math.max(120, above) + "px";
    list.classList.add("up");
  }
}


const drag = { who: null, endedAt: 0 };
function endDrag() {
  if (drag.who) drag.endedAt = Date.now();
  drag.who = null;
  document.body.classList.remove("drag-on");
  document.querySelectorAll("#rooms .room.drop").forEach((r) => r.classList.remove("drop"));
}

// Lights up whoever is talking, in the room list and on the tiles.
function markSpeakers(ids = speakingNow()) {
  document.querySelectorAll(".tile, #rooms .room-people li, #rooms .room-faces .avatar[data-id], #members.in-room .member[data-id]").forEach((t) => t.classList.toggle("speaking", ids.has(t.dataset.id)));
}

// Who is talking, measured here every 50 ms from the audio itself. The
// server's active-speaker events arrive several hundred ms late; this lights
// up as the first syllable plays and stays on briefly between words.
const vad = { ctx: null, nodes: new Map(), last: new Map(), set: new Set(), timer: 0, ok: false, buf: null };
const VAD_ON_DB = -50, VAD_HOLD_MS = 280;
function speakingNow() {
  return vad.ok ? vad.set : new Set((S.room?.activeSpeakers || []).map((s) => s.identity));
}
// A participant may (by a past glitch) have more than one microphone published;
// getTrackPublication/isMicrophoneEnabled look only at the first one, which can be
// a stale muted leftover while the real one is live. Use the live one, if any.
function liveMicPub(p) {
  let any = null;
  for (const pub of p.trackPublications.values()) {
    if (pub.source !== Track.Source.Microphone) continue;
    if (!pub.isMuted) return pub;
    any = any || pub;
  }
  return any;
}
const micEnabled = (p) => { const pub = liveMicPub(p); return !!pub && !pub.isMuted; };
function vadTracks() {
  const room = S.room, out = new Map();
  if (!room) return out;
  const mt = mic.track && !mic.track.isMuted ? mic.track.mediaStreamTrack : null; // what is actually sent (silent while PTT is up)
  if (mt && mt.readyState === "live") out.set(room.localParticipant.identity, mt);
  for (const p of room.remoteParticipants.values()) {
    const pub = liveMicPub(p);
    const t = pub?.track && !pub.isMuted ? pub.track.mediaStreamTrack : null;
    if (t && t.readyState === "live") out.set(p.identity, t);
  }
  return out;
}
function vadTick() {
  if (!S.room) { stopVad(); return; }
  try {
    if (!vad.ctx) { vad.ctx = new AudioContext(); vad.buf = new Float32Array(512); }
    if (vad.ctx.state === "suspended") vad.ctx.resume().catch(() => {});
    const want = vadTracks();
    for (const [id, n] of vad.nodes) if (want.get(id) !== n.track) { n.src.disconnect(); vad.nodes.delete(id); }
    for (const [id, track] of want) {
      if (vad.nodes.has(id)) continue;
      const src = vad.ctx.createMediaStreamSource(new MediaStream([track]));
      const an = vad.ctx.createAnalyser(); an.fftSize = 512;
      src.connect(an);
      vad.nodes.set(id, { track, src, an });
    }
    const now = performance.now(), next = new Set();
    for (const [id, n] of vad.nodes) {
      n.an.getFloatTimeDomainData(vad.buf);
      let sum = 0; for (const x of vad.buf) sum += x * x;
      const db = 10 * Math.log10(sum / vad.buf.length + 1e-12);
      if (db > VAD_ON_DB) vad.last.set(id, now);
      if (now - (vad.last.get(id) || 0) < VAD_HOLD_MS) next.add(id);
    }
    vad.ok = vad.ctx.state === "running";
    if (next.size !== vad.set.size || [...next].some((id) => !vad.set.has(id))) {
      vad.set = next;
      markSpeakers(next);
      const me = S.room?.localParticipant.identity;
      window.OpenCallDesktop?.talking?.(!!me && next.has(me));
    }
  } catch (e) {
    console.warn("vad:", e);
    vad.ok = false;
    stopVad();
  }
}
function startVad() { if (!vad.timer) vad.timer = setInterval(vadTick, 50); }
function stopVad() {
  clearInterval(vad.timer); vad.timer = 0;
  for (const n of vad.nodes.values()) n.src.disconnect();
  vad.nodes.clear(); vad.last.clear();
  if (vad.set.size) { vad.set = new Set(); markSpeakers(vad.set); }
  window.OpenCallDesktop?.talking?.(false);
}

// Dentro de uma sala os cards já mostram todo mundo: o painel de membros some,
// e volta (só com quem está na sala) enquanto você assiste a uma live.
let membersAuto = null;
function autoMembers() {
  const hide = false; // in a room the panel stays, listing only who is in it
  if (hide === membersAuto) return;
  membersAuto = hide;
  if (hide) setMembersVisible(false);
  else setMembersVisible(!ui.focus && !matchMedia("(max-width: 1100px)").matches && store.get("members", true));
}

// Right panel: everyone connected (and where they are), then offline.
function renderMembers() {
  autoMembers();
  // The Lobby is a waiting room: there everyone shows, offline included.
  if (S.room && !S.channel?.afk) return renderRoomMembers();
  $("#members").classList.remove("in-room");
  const on = S.members.filter((m) => m.online || m.channel_id);
  const off = S.members.filter((m) => !m.online && !m.channel_id);
  const where = (m) => {
    if (!m.channel_id) return "Conectado";
    const c = S.channels.find((x) => x.id === m.channel_id);
    return c?.afk ? "No Lobby" : "Em " + (c?.name || m.channel_name || "uma sala");
  };
  const item = (m, online) => el("div", {
    class: "member" + (online ? "" : " off"),
    oncontextmenu: online && m.id !== S.me?.id ? (e) => { e.preventDefault(); memberMenu(at(e), m); } : null,
  },
    avatar(m.display_name, m.identity, online ? "on" : "off"),
    el("div", { class: "mtext" }, el("b", {}, m.display_name, m.is_admin && icon("crown", "crown")),
      online && el("small", { class: "muted" }, where(m))));
  // replaceChildren() would print a null as the text "null", so drop empty slots first.
  $("#members-list").replaceChildren(...[
    el("div", { class: "mgroup" }, `Online — ${on.length}`),
    ...on.map((m) => item(m, true)),
    !on.length && el("div", { class: "mempty muted" }, "Ninguém conectado agora."),
    off.length && el("div", { class: "mgroup" }, `Offline — ${off.length}`),
    ...off.map((m) => item(m, false)),
  ].filter((n) => n instanceof Node));
}

// In a room: only the people in it, the one streaming first.
function renderRoomMembers() {
  $("#members").classList.add("in-room");
  const room = S.room, speaking = speakingNow();
  const info = new Map((S.channels.find((c) => c.id === S.channel?.id)?.participants || []).map((p) => [p.identity, p]));
  const all = [room.localParticipant, ...room.remoteParticipants.values()];
  const live = (p) => p === room.localParticipant ? S.sharing : [...p.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShare);
  all.sort((a, b) => live(b) - live(a) || (a.name || a.identity).localeCompare(b.name || b.identity));
  const meWatching = !!(S.watching && stage.video);
  const rows = all.map((p) => {
    const isMe = p === room.localParticipant, extra = info.get(p.identity) || {};
    const name = p.name || p.identity;
    const st = isMe ? voiceState(p.identity)
      : { deaf: !!extra.deaf, muted: !micEnabled(p), serverMuted: !!extra.server_muted };
    return el("div", {
      class: "member" + (speaking.has(p.identity) ? " speaking" : ""), "data-id": p.identity,
      oncontextmenu: isMe ? null : (e) => { e.preventDefault(); participantMenu(at(e), whoInCall(p, extra)); },
    },
      avatar(name, p.identity, "on"),
      el("div", { class: "mtext" },
        el("b", {}, name + (isMe ? " (você)" : ""), extra.is_admin && icon("crown", "crown")),
        el("small", { class: "muted" }, live(p) ? "Transmitindo" : isMe ? (meWatching ? "Assistindo" : "Na sala") : extra.watching ? "Assistindo" : "Na sala"),
        !isMe && S.localMuted[p.identity] ? el("small", { class: "localmute-tag" }, "Mutado só para você") : null),
      el("span", { class: "mstate" },
        live(p) ? el("span", { class: "live", title: "Transmitindo" }, "AO VIVO")
          : (isMe ? meWatching : extra.watching) ? el("span", { class: "live watch", title: "Assistindo a live" }, "LIVE") : null,
        live(p) ? null : stateIcon(st)));
  });
  $("#members-list").replaceChildren(
    el("div", { class: "mgroup" }, `Na sala — ${all.length}`),
    ...rows,
    el("div", { class: "mhint muted" }, "Todos os membros voltam a aparecer quando você sair da sala."));
}

function roomMenu(anchor, c) {
  popMenu(anchor, [
    { head: c.name },
    !c.permanent && { label: "Renomear sala", fn: () => dialog({
      title: "Renomear sala", input: { value: c.name, max: 40 }, ok: "Salvar",
      onOk: async ([name]) => { await api("PATCH", "/channels/" + c.id, { name }); await refreshState(); },
    }) },
    !c.permanent && { label: "Apagar sala", red: true, fn: () => dialog({
      title: `Apagar "${c.name}"?`, body: "Quem estiver nela será desconectado.", ok: "Apagar", danger: true,
      onOk: async () => { await api("DELETE", "/channels/" + c.id); await refreshState(); },
    }) },
  ].filter(Boolean));
}

$("#btn-new-room").onclick = () => dialog({
  title: "Criar sala de voz",
  body: "Cada pessoa pode ter uma sala. Ela some sozinha quando todos saírem. Com senha, só entra quem souber (admins entram sempre).",
  input: { placeholder: "Nome da sala", max: 40 },
  input2: { type: "password", placeholder: "Senha (opcional)", max: 72, autocomplete: "new-password" },
  ok: "Criar",
  onOk: async ([name, password]) => {
    const c = await api("POST", "/channels", { name: name.trim(), password });
    if (password) roomPass.set(c.id, password);
    await refreshState();
    const full = S.channels.find((x) => x.id === c.id);
    if (full) joinChannel(full);
  },
});

// ---------- joining / leaving ----------
// Passwords typed for locked rooms, kept for this tab (also across "Atualizar agora").
const roomPass = {
  get: (id) => JSON.parse(sessionStorage.getItem("opencall_roompass") || "{}")[id],
  set(id, pw) {
    const all = JSON.parse(sessionStorage.getItem("opencall_roompass") || "{}");
    if (pw) all[id] = pw; else delete all[id];
    sessionStorage.setItem("opencall_roompass", JSON.stringify(all));
  },
};

// A locked room: the password is asked before leaving the current room, so a
// wrong or cancelled one keeps the person where they were. Resolves to the
// join ticket, or null when cancelled.
async function lockedTicket(c) {
  const saved = roomPass.get(c.id);
  if (saved) {
    try { return await api("POST", `/channels/${c.id}/join`, { password: saved }); }
    catch (e) { if (!e.data?.need_password) throw e; roomPass.set(c.id, null); }
  } else {
    // Owner, admin, already inside or just moved here: no password needed.
    try { return await api("POST", `/channels/${c.id}/join`); }
    catch (e) { if (!e.data?.need_password) throw e; }
  }
  let info = null;
  const ok = await dialog({
    title: "Sala com senha",
    body: `Digite a senha da sala ${c.name}.`,
    input: { type: "password", placeholder: "Senha da sala", max: 72, autocomplete: "off" },
    ok: "Entrar",
    onOk: async ([pw]) => {
      if (!pw) throw new Error("Digite a senha.");
      info = await api("POST", `/channels/${c.id}/join`, { password: pw });
      roomPass.set(c.id, pw);
    },
  });
  return ok ? info : null;
}

async function joinChannel(c, { moved = false, quiet = false } = {}) {
  closeSidebar();
  ui.lobby = false; // entering (or clicking the room you're in) opens the room
  if (S.channel && S.channel.id === c.id && S.room) return showCall();
  // Switching is instant: the new room's ticket is asked for right away, the old
  // room hangs up in the background and the microphone already open moves over.
  let ticket;
  if (c.locked && !c.can_manage && !moved) {
    let info;
    try { info = await lockedTicket(c); } catch (e) { return toast(e.message); }
    if (!info) return;
    if (S.channel && S.channel.id === c.id && S.room) return;
    ticket = Promise.resolve(info);
  } else {
    ticket = api("POST", `/channels/${c.id}/join`);
  }
  ticket.catch(() => {});
  if (S.room) hangUp({ keepMic: true });

  S.channel = c;
  showCall();
  setConn("Conectando…", "warn");
  renderRooms();

  let info;
  try {
    info = await ticket;
    if (S.channel !== c) return; // already switched again
  } catch (e) {
    if (S.channel !== c) return;
    dropCarriedMic();
    toast(e.message);
    S.channel = null;
    showCall();
    return;
  }
  S.serverMuted = info.server_muted;
  if (S.serverMuted) dropCarriedMic();

  const room = new Room({ adaptiveStream: false, dynacast: true });
  S.room = room;
  bindRoom(room);

  try {
    await room.connect(info.url, info.token, { autoSubscribe: false });
    startVad();
    if (S.room !== room) { room.disconnect().catch(() => {}); return; }
  } catch (e) {
    if (S.room !== room) return;
    dropCarriedMic();
    console.error(e);
    toast("Não foi possível conectar à sala: " + e.message);
    S.room = null; S.channel = null;
    showCall();
    return;
  }
  setConn("Conectado", "ok");
  renderCount();
  if (!quiet) chime("me");
  reportDeaf();
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.trackPublications.values()) handlePublication(pub);
  }
  if (!S.serverMuted) await publishMic();
  // After the mic: Android only grants a background microphone once permission exists.
  // The away room is not a call: no notification, and the desktop app may update.
  if (c.afk) native("callEnded");
  else native("callStarted", { room: c.name });
  if (!room.canPlaybackAudio && c.afk) {
    document.addEventListener("click", () => room.startAudio(), { once: true });
  } else if (!room.canPlaybackAudio) {
    toast("Clique em qualquer lugar para liberar o áudio");
    document.addEventListener("click", () => room.startAudio(), { once: true });
  }
  renderTiles();
  refreshState();
  // The server caches room lists for a second; ask again once our join is visible.
  setTimeout(refreshState, 1500);
}

async function leaveRoom({ quiet = false } = {}) {
  if (!S.room) return;
  if (!quiet) chime("leave");
  hangUp();
  if (!quiet) { refreshState(); setTimeout(refreshState, 1500); }
}

// Leaves the current room at once: the screen updates now, LiveKit is told in
// the background (events from that room are ignored from here on).
function hangUp({ keepMic = false } = {}) {
  const room = S.room, ch = S.channel;
  if (!room) return;
  if (S.sharing && ch) api("POST", `/channels/${ch.id}/screen/release`).catch(() => {});
  const t = mic.track;
  if (keepMic && t && mic.pipeline) {
    mic.carry = true;
    room.localParticipant.unpublishTrack(t, false).catch(() => {});
  }
  resetCallState({ keepMic: keepMic && mic.carry, switching: keepMic });
  room.disconnect().catch(() => {});
}
// The microphone carried over from the previous room, when it can't be used.
function dropCarriedMic() {
  if (!mic.carry) return;
  mic.carry = false;
  mic.track?.stop();
  mic.pipeline?.stop();
  mic.pipeline = mic.track = null;
}

function resetCallState({ keepMic = false, switching = false } = {}) {
  if (!switching) native("callEnded");
  if (upd.webPending) setTimeout(reloadIfIdle, 1200); // a new version was waiting for the call to end
  thumbs.clear();
  stopCapture();
  if (!keepMic) {
    mic.carry = false;
    mic.pipeline?.stop();
    mic.pipeline = mic.track = null;
  }
  S.room = null; S.channel = null; S.sharing = false; S.watching = false;
  $("#audio-sink").replaceChildren();
  $("#stage-video").replaceChildren();
  showCall();
  renderRooms();
}

// The lobby (every room as a card) shows in the Lobby room, or when asked for
// with "Todas as salas"; the call keeps going behind it.
function showCall() {
  const inCall = !!S.channel;
  const inRoom = inCall && !S.channel.afk;
  const lobby = !inRoom || ui.lobby;
  $("#lobby").hidden = !lobby;
  $("#call").hidden = lobby;
  $("#controls").hidden = false; // settings stay reachable even when disconnected
  $("#call-title").textContent = lobby ? "" : S.channel.name;
  const back = $("#btn-all-rooms");
  back.hidden = !inRoom;
  if (inRoom) back.replaceChildren(icon(lobby ? "chevR" : "chevL"), el("span", {}, lobby ? "Voltar para " + S.channel.name : "Todas as salas"));
  document.querySelector(".topbar").classList.toggle("call-active", !lobby);
  $("#call-conn").hidden = lobby;
  $("#call-icon").hidden = lobby;
  if (lobby) $("#call-count").hidden = true;
  if (!inCall) { setFocus(false); showStage(false); $("#watch-offer").hidden = true; }
  renderControls();
}
$("#btn-all-rooms").onclick = () => { ui.lobby = !ui.lobby; showCall(); if (!ui.lobby) renderTiles(); };
$("#call-icon").append(icon("vol"));

function renderCount() {
  const n = S.room ? S.room.remoteParticipants.size + 1 : 0;
  $("#call-count").hidden = !n || !$("#call-title").textContent;
  $("#call-count").textContent = n === 1 ? "1 pessoa" : n + " pessoas";
}

function setConn(text, kind) {
  const c = $("#call-conn");
  c.textContent = text;
  c.className = "pill " + (kind || "");
}

// ---------- native apps ----------
// Phones (and the Android app) can't share the screen: voice and watching only.
const CAN_SHARE = !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad/i.test(navigator.userAgent);
const IN_APP = /OpenCallDesktop/.test(navigator.userAgent) || !!window.Capacitor?.isNativePlatform?.();
// The Android app keeps the mic alive in the background with a notification while in a call.
$("#pw-eye").onclick = () => {
  const i = $("#login-form [name=password]"), show = i.type === "password";
  i.type = show ? "text" : "password";
  $("#pw-eye").classList.toggle("on", show);
  $("#pw-eye").title = show ? "Esconder senha" : "Mostrar senha";
  i.focus();
};
if (IN_APP) document.querySelectorAll(".get-app").forEach((a) => ((a.closest("p") || a).hidden = true));
function native(method, args = {}) {
  const P = window.Capacitor?.Plugins?.OpenCall;
  if (P?.[method]) P[method](args).catch(() => {});
  // The desktop app installs its own updates only outside calls.
  window.OpenCallDesktop?.callState?.(method === "callStarted");
}

// ---------- join/leave sounds ----------
// Synthesized (no files), quiet on purpose. Entering is a water drop: a sine
// whose pitch jumps up fast as it fades. Leaving is a soft "bloop" sliding down.
const sfx = { ctx: null };
// Join / leave sounds, made on the spot (no files). Each part:
// [delay s, start Hz, end Hz, sweep s, length s, volume share, wave]
const SFX = {
  gota: ["Gota", [[0, 480, 1500, 0.07, 0.16, 1, "sine"]]],
  descida: ["Descida", [[0, 620, 210, 0.16, 0.26, 0.9, "triangle"]]],
  plim: ["Plim", [[0, 1320, 1320, 0.01, 0.25, 1, "sine"], [0, 2640, 2640, 0.01, 0.12, 0.3, "sine"]]],
  sobe: ["Dois toques ↑", [[0, 660, 660, 0.01, 0.12, 1, "sine"], [0.11, 990, 990, 0.01, 0.18, 1, "sine"]]],
  desce: ["Dois toques ↓", [[0, 990, 990, 0.01, 0.12, 1, "sine"], [0.11, 660, 660, 0.01, 0.18, 1, "sine"]]],
  sino: ["Sino", [[0, 880, 880, 0.01, 0.6, 1, "sine"], [0, 1760, 1760, 0.01, 0.35, 0.4, "sine"], [0, 2640, 2640, 0.01, 0.2, 0.2, "sine"]]],
  arpejo: ["Arpejo", [[0, 523, 523, 0.01, 0.18, 1, "sine"], [0.07, 659, 659, 0.01, 0.18, 1, "sine"], [0.14, 784, 784, 0.01, 0.24, 1, "sine"]]],
  tchau: ["Tchau", [[0, 784, 784, 0.01, 0.18, 1, "sine"], [0.08, 622, 622, 0.01, 0.18, 1, "sine"], [0.16, 523, 523, 0.01, 0.26, 1, "sine"]]],
  pop: ["Pop", [[0, 300, 900, 0.03, 0.08, 1, "sine"]]],
  bolha: ["Bolhas", [[0, 250, 1200, 0.12, 0.14, 1, "sine"], [0.09, 350, 1500, 0.1, 0.12, 0.6, "sine"]]],
  moeda: ["Moeda", [[0, 988, 988, 0.01, 0.08, 0.45, "square"], [0.08, 1319, 1319, 0.01, 0.3, 0.45, "square"]]],
  laser: ["Laser", [[0, 1800, 300, 0.18, 0.2, 0.5, "sawtooth"]]],
  retro: ["8-bit", [[0, 523, 523, 0.01, 0.07, 0.45, "square"], [0.07, 659, 659, 0.01, 0.07, 0.45, "square"], [0.14, 784, 784, 0.01, 0.12, 0.45, "square"]]],
  assobio: ["Assobio", [[0, 900, 1800, 0.25, 0.3, 0.8, "sine"]]],
  madeira: ["Toc toc", [[0, 800, 500, 0.02, 0.06, 1, "triangle"], [0.12, 900, 560, 0.02, 0.06, 1, "triangle"]]],
  xilofone: ["Xilofone", [[0, 1046, 1046, 0.005, 0.18, 1, "triangle"], [0.09, 1568, 1568, 0.005, 0.22, 1, "triangle"]]],
  aviso: ["Notificação", [[0, 1175, 1175, 0.01, 0.1, 1, "sine"], [0.1, 1568, 1568, 0.01, 0.25, 1, "sine"]]],
  dingdong: ["Ding-dong", [[0, 784, 784, 0.01, 0.4, 1, "sine"], [0.25, 622, 622, 0.01, 0.5, 1, "sine"]]],
  grave: ["Grave", [[0, 180, 120, 0.2, 0.3, 1, "sine"], [0, 360, 240, 0.2, 0.2, 0.4, "sine"]]],
  brilho: ["Brilho", [[0, 2093, 2093, 0.005, 0.12, 0.6, "sine"], [0.05, 2637, 2637, 0.005, 0.12, 0.6, "sine"], [0.1, 3136, 3136, 0.005, 0.2, 0.6, "sine"]]],
};
const sfxPick = (slot) => { const k = store.get(slot === "leave" ? "sfxLeave" : "sfxJoin", slot === "leave" ? "descida" : "gota"); return k === "none" || SFX[k] ? k : slot === "leave" ? "descida" : "gota"; };

// Saída escolhida em Áudio ("" = padrão do sistema), usada também pelos sons do app e pela voz do aviso.
const outSink = () => { const o = AudioPrefs.get().outputId; return !o || o === "default" ? "" : o; };
function sinkCtx(ctx) {
  if (ctx.setSinkId && ctx.sinkId !== outSink()) ctx.setSinkId(outSink()).catch(() => {});
  return ctx;
}
function playSfx(parts, gain = 1) {
  try {
    const ctx = sinkCtx(sfx.ctx ||= new AudioContext());
    if (ctx.state === "suspended") ctx.resume();
    const vol = 0.07 * gain * (AudioPrefs.get().outputVol / 100) * prefVol("sfxVol");
    for (const [d, f0, f1, sweep, len, share, wave] of parts) {
      const t = ctx.currentTime + d;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = wave;
      o.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol * share, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + len + 0.02);
    }
  } catch {}
}
function chime(kind) {
  if (S.deaf || store.get("sounds", true) === false) return;
  const k = sfxPick(kind === "leave" ? "leave" : "join");
  if (k === "none") return;
  playSfx(SFX[k][1]);
  if (kind === "me") { // you arriving: the same sound, a touch higher, twice
    const up = SFX[k][1].map(([d, a, b2, sw, len, sh, w]) => [d + 0.13, a * 1.33, b2 * 1.33, sw, len, sh * 0.6, w]);
    playSfx(up);
  }
}
// Live começou / acabou na sala: um "tu-du-dum" subindo e o mesmo descendo.
const LIVE_SFX = {
  on: [[0, 523, 523, 0.01, 0.14, 1, "sine"], [0.1, 784, 784, 0.01, 0.14, 1, "sine"], [0.2, 1046, 1046, 0.01, 0.32, 1, "sine"],
    [0.2, 2093, 2093, 0.01, 0.2, 0.25, "sine"]],
  off: [[0, 1046, 1046, 0.01, 0.14, 1, "sine"], [0.1, 784, 784, 0.01, 0.14, 1, "sine"], [0.2, 523, 523, 0.01, 0.34, 1, "sine"]],
};
const liveChimeAt = { t: 0, on: true, off: 0 };
function liveChime(on) {
  if (S.deaf || store.get("sounds", true) === false || store.get("sfxLive", true) === false) return;
  // O mesmo aviso repetido (trocar de tela, eventos duplicados) toca uma vez só.
  const now = Date.now(), k = on ? "t" : "off";
  if (now - liveChimeAt[k] < 1500) return;
  liveChimeAt[k] = now;
  playSfx(LIVE_SFX[on ? "on" : "off"], 1.3);
}

function renderSfx() {
  for (const slot of ["join", "leave"]) {
    const cur = sfxPick(slot), key = slot === "leave" ? "sfxLeave" : "sfxJoin";
    // A compact list: pick from the menu (it plays), or press play to hear it again.
    // The default sound of each slot shows up first, named "Padrão".
    const def = slot === "leave" ? "descida" : "gota";
    const play = () => { if (sel.value !== "none") playSfx(SFX[sel.value][1]); };
    const sel = el("select", { "aria-label": slot === "leave" ? "Som de quando alguém sai" : "Som de quando alguém entra",
      onchange: () => { store.set(key, sel.value); play(); renderSfx(); } },
      [[def, "Padrão"], ["none", "Nenhum"], ...Object.entries(SFX).filter(([k]) => k !== def).map(([k, [name]]) => [k, name])]
        .map(([k, name]) => el("option", { value: k }, name)));
    sel.value = cur;
    $("#sfx-" + slot).replaceChildren(sel,
      el("button", { type: "button", class: "ghost sfx-play", title: "Ouvir", "aria-label": "Ouvir", disabled: cur === "none", onclick: play }, icon("play")));
  }
}

// ---------- LiveKit events ----------
function bindRoom(room) {
  // A room being hung up in the background must not touch the current call.
  const on = room.on.bind(room);
  room.on = (ev, fn) => on(ev, (...a) => { if (S.room === room) fn(...a); });
  room
    .on(RoomEvent.TrackPublished, (pub) => { if (pub.source === Track.Source.ScreenShare) liveChime(true); handlePublication(pub); })
    .on(RoomEvent.TrackSubscribed, onSubscribed)
    .on(RoomEvent.TrackUnsubscribed, (track, pub, participant) => {
      track.detach().forEach((e) => e.remove());
      dropAudio(pub.trackSid);
      if (track.source === Track.Source.ScreenShare) {
        thumbs.delete(participant.identity);
        showStage(false);
        renderTiles();
      }
    })
    .on(RoomEvent.TrackUnpublished, (pub) => {
      pub.track?.detach().forEach((e) => e.remove());
      dropAudio(pub.trackSid);
      if (pub.source === Track.Source.ScreenShare) { liveChime(false); reportWatching(false); S.watching = false; showStage(false); }
      renderTiles(); renderWatchOffer();
    })
    .on(RoomEvent.LocalTrackUnpublished, (pub) => {
      if (pub.source === Track.Source.ScreenShare) {
        pub.track?.detach().forEach((e) => e.remove());
        const mst = pub.track?.mediaStreamTrack;
        const current = !share.stream || !mst || share.stream.getTracks().includes(mst);
        if (current) {
          liveChime(false);
          thumbs.delete(room.localParticipant.identity);
          onMyShareEnded();
        }
      }
      if (pub.source === Track.Source.Microphone && pub.track === mic.track && !mic.busy) {
        // Unpublished by the server (admin mute): the pipeline is useless now.
        mic.pipeline?.stop();
        mic.pipeline = mic.track = null;
      }
      renderControls(); renderTiles();
    })
    .on(RoomEvent.ActiveSpeakersChanged, (speakers) => { if (!vad.ok) markSpeakers(new Set(speakers.map((s) => s.identity))); })
    .on(RoomEvent.ParticipantConnected, () => { chime("join"); renderTiles(); renderCount(); refreshState(); })
    .on(RoomEvent.ParticipantDisconnected, (p) => {
      // Saiu da sala transmitindo: a live acabou junto.
      if (p && [...p.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShare)) liveChime(false);
      chime("leave"); renderTiles(); renderCount(); renderWatchOffer(); refreshState(); })
    .on(RoomEvent.TrackMuted, () => { renderTiles(); if (!drag.who) renderRooms(); })
    .on(RoomEvent.TrackUnmuted, () => { renderTiles(); if (!drag.who) renderRooms(); })
    .on(RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.source === Track.Source.ScreenShare) liveChime(true);
      // No preview of your own screen: your card just says AO VIVO.
      renderTiles(); renderControls();
    })
    .on(RoomEvent.DataReceived, onServerMessage)
    .on(RoomEvent.Reconnecting, () => setConn("Reconectando…", "warn"))
    .on(RoomEvent.Reconnected, () => setConn("Conectado", "ok"))
    .on(RoomEvent.Disconnected, (reason) => {
      if (S.leavingOnPurpose || S.room !== room) return;
      const msg = {
        [DisconnectReason.DUPLICATE_IDENTITY]: "Você entrou em outra aba ou aparelho.",
        [DisconnectReason.PARTICIPANT_REMOVED]: "Você foi removido da sala.",
        [DisconnectReason.ROOM_DELETED]: "A sala foi apagada.",
      }[reason] || "Você foi desconectado.";
      toast(msg, 5000);
      chime("leave");
      resetCallState();
      refreshState();
    });
}

// Voice is always subscribed; the screen only when the user clicks "Assistir".
function handlePublication(pub) {
  const src = pub.source;
  if (src === Track.Source.Microphone) pub.setSubscribed(true);
  // Screen video and sound download only after "Assistir".
  else if (src === Track.Source.ScreenShare || src === Track.Source.ScreenShareAudio) {
    // After "Atualizar agora" the page comes back watching, like before the reload.
    if (src === Track.Source.ScreenShare && S.autoWatch) { S.autoWatch = false; reportWatching(true); S.watching = true; }
    pub.setSubscribed(S.watching);
  }
  renderTiles();
  renderWatchOffer();
}

// detach() can miss elements once the SDK has dropped the track; match by sid too.
function dropAudio(sid) {
  document.querySelectorAll("#audio-sink audio").forEach((a) => { if (a.dataset.sid === sid) { boostVoice(a, 0); a.remove(); } });
}

function onSubscribed(track, pub, participant) {
  if (track.source === Track.Source.ScreenShareAudio && !S.watching) { pub.setSubscribed(false); return; }
  if (track.kind === "audio") {
    playAudio(track, pub, participant);
  } else if (track.source === Track.Source.ScreenShare) {
    if (S.watching) attachStage(track, participant, pub);
  }
}
// One <audio> per remote audio track, never two.
function playAudio(track, pub, participant) {
  if ([...document.querySelectorAll("#audio-sink audio")].some((x) => x.dataset.sid === pub.trackSid)) { applyVolumes(); return; }
  {
    const a = track.attach();
    a.dataset.source = track.source;
    a.dataset.identity = participant.identity;
    a.dataset.sid = pub.trackSid;
    $("#audio-sink").append(a);
    applyVolumes();
  }
}

function onServerMessage(payload, participant, kind, topic) {
  if (participant || topic !== "opencall") return; // only trust the server itself
  let m;
  try { m = JSON.parse(new TextDecoder().decode(payload)); } catch { return; }
  switch (m.type) {
    case "move": {
      toast(`Um admin moveu você para "${m.channel_name}"`);
      const dest = S.channels.find((c) => c.id === m.channel_id) || { id: m.channel_id, name: m.channel_name };
      joinChannel(dest, { moved: true });
      break;
    }
    case "kicked":
      toast("Um admin removeu você da sala.", 5000);
      leaveRoom();
      break;
    case "server_mute":
      S.serverMuted = m.muted;
      toast(m.muted ? "Um admin silenciou seu microfone." : "Seu microfone foi liberado.");
      if (!m.muted) waitForPermission(2).then(publishMic);
      renderControls(); renderTiles();
      break;
    case "screen_stopped":
      toast("Um admin encerrou sua transmissão.");
      onMyShareEnded(true);
      break;
  }
}

// The server updates permissions a moment after an API call; publishing
// before the SDK sees them would be rejected. 2 = MICROPHONE, 3 = SCREEN_SHARE.
function waitForPermission(source) {
  const has = () => {
    const perm = S.room?.localParticipant?.permissions;
    if (!perm) return true;
    const srcs = perm.canPublishSources || [];
    return perm.canPublish && (srcs.length === 0 || srcs.includes(source));
  };
  return new Promise((resolve) => {
    if (!S.room || has()) return resolve();
    const t = setTimeout(done, 3000);
    function done() { clearTimeout(t); S.room?.off(RoomEvent.ParticipantPermissionsChanged, check); resolve(); }
    function check() { if (has()) done(); }
    S.room.on(RoomEvent.ParticipantPermissionsChanged, check);
  });
}

// ---------- microphone ----------
function micPublishOpts() {
  const q = VOICE_QUALITY[AudioPrefs.get().quality] || VOICE_QUALITY.normal;
  return { source: Track.Source.Microphone, dtx: q.dtx, red: true, audioPreset: { maxBitrate: q.maxBitrate } };
}
async function publishMic() {
  if (!S.room || S.serverMuted || mic.busy) return;
  mic.busy = true;
  if (mic.carry && mic.track) {
    // Same microphone, new room: no need to open it again.
    mic.carry = false;
    try {
      await S.room.localParticipant.publishTrack(mic.track, micPublishOpts());
      await dropStrayMics();
      if (!S.micOn || S.deaf) await mic.track.mute(); else await mic.track.unmute();
      applyPtt();
      mic.busy = false;
      renderControls(); renderTiles();
      return;
    } catch (e) {
      console.warn("mic carry:", e);
    }
  }
  mic.carry = false;
  try {
    await dropMic();
    const pipe = new MicPipeline();
    let mst;
    try {
      mst = await pipe.start(AudioPrefs.get());
    } catch (e) {
      pipe.stop();
      S.micOn = false;
      toast(e.name === "NotAllowedError" ? "Permita o acesso ao microfone no navegador." : "Microfone: " + e.message, 5000);
      return;
    }
    if (pipe.swapped) toast(`O microfone padrão do seu PC é "${pipe.swapped.from}", que grava o som do computador. Usando "${pipe.swapped.to}".`, 8000);
    const dfnFail = () => toast("A IA forte (DeepFilterNet) não funcionou neste aparelho: seguindo sem ela. Tente a IA leve.", 8000);
    if (pipe.dfnFailed) dfnFail(); else pipe.onDfnFail = dfnFail;
    if (pipe.loopbackOnly) toast(`Atenção: seu PC não tem microfone, só "${pipe.loopbackOnly}", que manda o som do computador pra todos. Conecte um microfone ou fone com mic.`, 10000);
    const track = new LK.LocalAudioTrack(mst, undefined, true);
    mic.pipeline = pipe;
    mic.track = track;
    await S.room.localParticipant.publishTrack(track, micPublishOpts());
    await dropStrayMics();
    if (!S.micOn || S.deaf) await track.mute();
    applyPtt();
  } catch (e) {
    console.error(e);
    mic.pipeline?.stop();
    mic.pipeline = mic.track = null;
    toast("Não foi possível ativar o microfone: " + e.message);
  } finally {
    mic.busy = false;
    renderControls();
    renderTiles();
  }
}

async function dropMic() {
  const t = mic.track;
  mic.track = null;
  if (t && S.room) await S.room.localParticipant.unpublishTrack(t, true).catch(() => {});
  await dropStrayMics();
  mic.pipeline?.stop();
  mic.pipeline = null;
}
// Microphone publications other than mic.track (left behind by a failed
// unpublish or an interrupted publish) make others see us muted: remove them.
async function dropStrayMics() {
  const lp = S.room?.localParticipant;
  if (!lp) return;
  for (const pub of [...lp.trackPublications.values()]) {
    if (pub.source === Track.Source.Microphone && pub.track && pub.track !== mic.track) {
      await lp.unpublishTrack(pub.track, true).catch((e) => console.warn("stray mic:", e));
    }
  }
}
async function unpublishMic() {
  mic.busy = true;
  try { await dropMic(); } finally { mic.busy = false; }
}

// Push to talk: the mic stays published and "on" for everyone; while the key
// is up it just sends silence (no mute signal, so nobody sees a crossed mic).
const PTT = {
  held: false,
  get() {
    let p = {};
    try { p = JSON.parse(localStorage.getItem("opencall_ptt") || "{}"); } catch {}
    const release = Number.isFinite(p.release) ? Math.max(0, Math.min(1000, p.release)) : 300;
    return { mode: p.mode === "ptt" ? "ptt" : "voice", code: p.code || "KeyV", label: p.label || "V", release };
  },
  set(p) { try { localStorage.setItem("opencall_ptt", JSON.stringify(p)); } catch {} },
  on() { return this.get().mode === "ptt"; },
};
function applyPtt() {
  const t = mic.track?.mediaStreamTrack;
  if (t && !mic.track.isMuted) t.enabled = !PTT.on() || PTT.held;
}
// Letting go of the key keeps the mic open a moment longer, so the last
// syllable (released together with the key) is not cut off.
function pttPress(down) {
  if (!PTT.on()) return;
  clearTimeout(PTT.releaseTimer);
  if (down) {
    PTT.held = true;
    applyPtt();
    document.body.classList.add("ptt-held");
    return;
  }
  if (!PTT.held) return;
  const off = () => { PTT.held = false; applyPtt(); document.body.classList.remove("ptt-held"); };
  const ms = PTT.get().release;
  if (ms > 0) PTT.releaseTimer = setTimeout(off, ms); else off();
}
const keyLabel = (e) => {
  if (e.code.startsWith("Key")) return e.code.slice(3);
  if (e.code.startsWith("Digit")) return e.code.slice(5);
  const names = { Space: "Espaço", Backquote: "'", CapsLock: "Caps Lock", Tab: "Tab", ShiftLeft: "Shift esq.", ShiftRight: "Shift dir.",
    ControlLeft: "Ctrl esq.", ControlRight: "Ctrl dir.", AltLeft: "Alt", AltRight: "Alt Gr", Mouse3: "Mouse lateral (trás)", Mouse4: "Mouse lateral (frente)" };
  return names[e.code] || (e.key?.length === 1 ? e.key.toUpperCase() : e.code);
};
const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !/^(radio|checkbox|range|button)$/.test(t.type));
let pttCapture = null; // set while choosing a key in settings
document.addEventListener("keydown", (e) => {
  if (pttCapture) { e.preventDefault(); e.stopPropagation(); pttCapture(e.code === "Escape" ? null : { code: e.code, label: keyLabel(e) }); return; }
  // The talk key does nothing else (no F = full screen, no Space = scroll).
  if (PTT.on() && e.code === PTT.get().code && !typing(e.target)) { if (!e.repeat) pttPress(true); e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener("keyup", (e) => { if (PTT.on() && e.code === PTT.get().code) pttPress(false); }, true);
document.addEventListener("mousedown", (e) => {
  if (e.button < 3) return;
  const code = "Mouse" + e.button;
  if (pttCapture) { e.preventDefault(); pttCapture({ code, label: keyLabel({ code }) }); return; }
  if (PTT.on() && PTT.get().code === code) { e.preventDefault(); pttPress(true); }
}, true);
document.addEventListener("mouseup", (e) => { if (e.button >= 3 && PTT.on() && PTT.get().code === "Mouse" + e.button) { e.preventDefault(); pttPress(false); } }, true);
// Side mouse buttons also mean back/forward: keep them from leaving the page.
document.addEventListener("auxclick", (e) => { if (e.button >= 3 && PTT.on()) e.preventDefault(); }, true);
// In a browser a key let go in another window is never seen: let go on blur.
// The desktop app hears the key everywhere, so it tells us itself.
window.addEventListener("blur", () => { if (!PTT.global) pttPress(false); });
document.addEventListener("visibilitychange", () => { if (document.hidden && !PTT.global) pttPress(false); });
const nativePtt = window.OpenCallDesktop?.ptt;
nativePtt?.onPress((down) => pttPress(down));
async function syncNativePtt() {
  if (!nativePtt) return;
  const p = PTT.get();
  try { PTT.global = await nativePtt.set(p.mode === "ptt" ? p.code : null); } catch { PTT.global = false; }
  const hint = $("#ptt-hint");
  if (hint) hint.textContent = "Evita cortar o fim da frase. " + (PTT.global
    ? "Funciona mesmo com o Callz minimizado ou com um jogo na frente. Também aceita os botões laterais do mouse."
    : window.OpenCallDesktop?.platform === "linux"
      ? "Para funcionar fora do Callz (jogo na frente), libere a leitura do teclado uma vez no terminal: sudo usermod -aG input $USER — depois saia e entre de novo na sessão."
    : nativePtt ? "Funciona com o Callz em foco (neste sistema o app não consegue ouvir o teclado fora dele)."
    : "Funciona com o Callz em foco. No app Callz para computador funciona até minimizado.");
}
syncNativePtt();

async function applyMicMute() {
  const want = S.micOn && !S.deaf && !S.serverMuted;
  if (mic.track) {
    try { want ? await mic.track.unmute() : await mic.track.mute(); } catch (e) { console.warn(e); }
    applyPtt();
  } else if (want && S.room) {
    await publishMic();
  }
  renderControls();
  renderTiles();
  if (!drag.who) renderRooms();
}

async function toggleMic() {
  if (S.channel?.afk) return toast("Na sala " + S.channel.name + " todos ficam mutados.");
  if (S.serverMuted) {
    if (!S.me?.is_admin || !S.room) return toast("Seu microfone foi silenciado por um admin.");
    // Admins may lift a mute put on them by another admin.
    try {
      await api("POST", `/channels/${S.channel.id}/mute`, { identity: S.room.localParticipant.identity, muted: false });
    } catch (e) { toast(e.message); }
    return;
  }
  if (S.deaf) { S.deaf = false; applyVolumes(); }
  S.micOn = !S.micOn;
  applyMicMute();
  voiceCue(S.micOn ? "micOn" : "micOff");
}

function toggleDeaf() {
  S.deaf = !S.deaf;
  applyVolumes();
  applyMicMute();
  reportDeaf();
  if (!drag.who) renderRooms();
  voiceCue(S.deaf ? "soundOff" : "soundOn");
}

// Spoken cues when muting (like a headset says "microphone muted"). Uses the
// system's voices; where there are none (some Linux, Android) a short tone instead.
const VOICE_CUES = {
  en: { micOff: "Microphone muted", micOn: "Microphone activated", soundOff: "Sound muted", soundOn: "Sound activated" },
  pt: { micOff: "Microfone desligado", micOn: "Microfone ligado", soundOff: "Som desligado", soundOn: "Som ligado" },
};
const CUE_TONES = { micOff: "desce", micOn: "sobe", soundOff: "desce", soundOn: "sobe" };
if ("speechSynthesis" in window) { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); }
const cueClip = { a: null };
// Vozes gravadas (Piper; inglês em domínio público, português CC0) em sons/voz/<voz>-<frase>.ogg.
const CUE_VOICES = ["en-mulher", "en-mulher2", "en-homem", "en-homem2", "pt-cadu", "pt-faber", "pt-jeff", "sis-en", "sis-pt"];
function cueVoice() {
  const v = store.get("voiceLang", "en-mulher");
  if (v === "en") return "en-mulher"; // escolha antiga (só o idioma)
  if (v === "pt") return "pt-cadu";
  return CUE_VOICES.includes(v) ? v : "en-mulher";
}
// Volume próprio (0–200 %, padrão 40 %) dos sons do app e da voz do aviso, por cima do volume geral.
const prefVol = (k) => { const v = Number(store.get(k, 40)); return (v >= 0 && v <= 200 ? v : 40) / 100; };
const cueRate = () => { const r = Number(store.get("voiceRate", 1.15)); return r >= 0.8 && r <= 2 ? r : 1.15; };
function voiceCue(key, teste = false) {
  if (!teste && store.get("voiceCues", true) === false) return;
  const escolha = cueVoice();
  const lang = escolha.endsWith("en") || escolha.startsWith("en") ? "en" : "pt";
  const gravada = escolha.startsWith("sis-") ? (lang === "pt" ? "pt-cadu" : "en-mulher") : escolha;
  const voices = escolha.startsWith("sis-") && "speechSynthesis" in window ? speechSynthesis.getVoices() : [];
  const voice = voices.find((v) => v.lang.toLowerCase().startsWith(lang) && v.localService) || voices.find((v) => v.lang.toLowerCase().startsWith(lang));
  const extra = prefVol("cueVol");
  const vol = Math.min(1, Math.max(0.05, AudioPrefs.get().outputVol / 100 * Math.min(1, extra)));
  // Sem voz no sistema (app de computador no Linux, alguns Android): a frase gravada.
  if (!voice) {
    try {
      cueClip.a?.pause();
      const a = (cueClip.a = new Audio(`sons/voz/${gravada}-${key}.ogg`));
      a.volume = vol;
      a.preservesPitch = true; // mais rápida sem ficar fina
      a.playbackRate = cueRate();
      if (canPickOutput && outSink()) a.setSinkId(outSink()).catch(() => {});
      if (extra > 1) { // acima de 100%: reforço pelo Web Audio
        try {
          const ctx = sinkCtx(sfx.ctx ||= new AudioContext());
          const g = ctx.createGain(); g.gain.value = extra;
          ctx.createMediaElementSource(a).connect(g).connect(ctx.destination);
        } catch {}
      }
      a.play().catch(() => playSfx(SFX[CUE_TONES[key]][1], 2));
    } catch { playSfx(SFX[CUE_TONES[key]][1], 2); }
    return;
  }
  speechSynthesis.cancel(); // pressing fast says only the last state
  const u = new SpeechSynthesisUtterance(VOICE_CUES[lang][key]);
  u.voice = voice; u.lang = voice.lang; u.rate = 1.1 * cueRate();
  u.volume = vol;
  speechSynthesis.speak(u);
}
// The others see a "sound off" headset next to your name.
function reportDeaf() {
  api("POST", "/me/deaf", { deaf: !!S.deaf }).catch(() => {});
  const me = S.room?.localParticipant.identity;
  for (const c of S.channels) for (const p of c.participants) if (p.identity === me) p.deaf = !!S.deaf;
}

// One icon per person: sound off > mic off > headset (lights up while talking).
function voiceState(identity, fallback = {}) {
  const room = S.room;
  const inCall = room && S.channel && S.channels.find((c) => c.id === S.channel.id)?.participants.some((p) => p.identity === identity);
  if (room && identity === room.localParticipant.identity) {
    return { deaf: !!S.deaf, muted: !(S.micOn && !S.serverMuted && mic.track), serverMuted: S.serverMuted };
  }
  const rp = inCall ? room.remoteParticipants.get(identity) : null;
  return {
    deaf: !!fallback.deaf,
    muted: rp ? !micEnabled(rp) : !!(fallback.muted || fallback.server_muted),
    serverMuted: !!fallback.server_muted,
  };
}
function stateIcon(v) {
  if (v.deaf) return el("span", { class: "vs off", title: "Som desligado" }, icon("headOff"));
  if (v.muted) return el("span", { class: "vs off" + (v.serverMuted ? " admin" : ""), title: v.serverMuted ? "Silenciado por um admin" : "Microfone desligado" }, icon("micOff"));
  return el("span", { class: "vs talk", title: "Falando quando acende" }, icon("head"));
}

// ---------- output volumes ----------
// Sliders are perceptual: 50% sounds like half as loud (about -12 dB), not -6 dB.
const loud = (pct) => Math.min(1, Math.max(0, pct / 100)) ** 2;

// Reforço de voz (101–200%, só escolhido na mão): o <audio> não passa de 100%,
// então a voz vai por um ganho do Web Audio, com um limitador para não estourar.
const boost = { ctx: null, nodes: new Map() };
function boostVoice(a, gain, sinkId) {
  const id = a.dataset.sid || a.dataset.identity;
  let n = boost.nodes.get(id);
  if (!gain) {
    if (n) { try { n.src.disconnect(); n.gain.disconnect(); n.lim.disconnect(); } catch {} boost.nodes.delete(id); }
    return false;
  }
  try {
    const ctx = (boost.ctx ||= new AudioContext());
    if (ctx.state === "suspended") ctx.resume();
    if (sinkId !== undefined && ctx.setSinkId && ctx.sinkId !== sinkId) ctx.setSinkId(sinkId).catch(() => {});
    if (!n || n.stream !== a.srcObject) {
      if (n) boostVoice(a, 0);
      if (!a.srcObject) return false;
      const src = ctx.createMediaStreamSource(a.srcObject);
      const g = ctx.createGain();
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.1;
      src.connect(g).connect(lim).connect(ctx.destination);
      n = { src, gain: g, lim, stream: a.srcObject };
      boost.nodes.set(id, n);
    }
    n.gain.gain.setTargetAtTime(gain, ctx.currentTime, 0.03);
    return true;
  } catch { return false; }
}

function applyVolumes() {
  const p = AudioPrefs.get();
  const master = loud(p.outputVol);
  document.querySelectorAll("#audio-sink audio").forEach((a) => {
    const isStream = a.dataset.source === Track.Source.ScreenShareAudio;
    const per = isStream ? (S.stageMuted ? 0 : S.stageVol)
      : S.localMuted[a.dataset.identity] ? 0 : (S.vols[a.dataset.identity] ?? 100);
    a.volume = master * loud(per);
    // Acima de 100%: o <audio> fica mudo (mas tocando) e a voz sai reforçada pelo Web Audio.
    const reforco = !isStream && per > 100 && !S.deaf
      && boostVoice(a, master * (per / 100) ** 2, canPickOutput && p.outputId ? (p.outputId === "default" ? "" : p.outputId) : undefined);
    if (!reforco) boostVoice(a, 0);
    // The live's sound plays only while watching, whatever the server still sends.
    // Silencing the room (headset) leaves the live alone: it has its own mute on the player.
    a.muted = (S.deaf && !isStream) || per === 0 || (isStream && !S.watching) || reforco;
    if (canPickOutput && p.outputId && a.sinkId !== (p.outputId === "default" ? "" : p.outputId)) {
      a.setSinkId(p.outputId === "default" ? "" : p.outputId).catch(() => {});
    }
  });
}

// ---------- audio settings dialog ----------
const audioDlg = {
  temp: null,      // pipeline used only for the meter when not in a call
  raf: 0,
  monitor: null,   // <audio> playing the processed mic back
};

async function startAudioPanel() {
  if (audioDlg.raf) return;
  audioDlg.raf = -1;
  const f = $("#audio-form");
  const p = AudioPrefs.get();
  if (!mic.pipeline) {
    try { audioDlg.temp = new MicPipeline(); await audioDlg.temp.start(p); }
    catch { audioDlg.temp?.stop(); audioDlg.temp = null; }
  }
  await fillDevices(p);
  for (const el of f.elements) {
    if (!el.name || !(el.name in p)) continue;
    if (el.type === "checkbox") el.checked = !!p[el.name];
    else if (el.type === "radio") el.checked = el.value === p[el.name];
    else el.value = p[el.name];
  }
  $("#a-output").disabled = !canPickOutput;
  syncPttForm();
  syncAudioLabels();
  if (!audioDlg.raf) return; // closed while loading
  const tick = () => {
    const pipe = mic.pipeline || audioDlg.temp;
    const db = pipe ? pipe.levelDb() : -100;
    const pct = Math.max(0, Math.min(100, (db + 80) / 60 * 100));
    const fill = $("#a-meter-fill");
    fill.style.width = pct + "%";
    const gi = pipe?.gateInfo;
    if (f.gate.checked && f.gateAuto.checked && gi) $("#a-meter-mark").style.left = Math.max(0, Math.min(100, (gi.openAt + 80) / 60 * 100)) + "%";
    fill.classList.toggle("closed", f.gate.checked && (gi ? !gi.open : db < Number(f.gateDb.value)));
    audioDlg.raf = requestAnimationFrame(tick);
  };
  tick();
}

async function fillDevices(p) {
  const { inputs, outputs } = await listDevices();
  const opts = (list, sel) => [el("option", { value: "default" }, "Padrão do sistema"),
    ...list.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) =>
      el("option", { value: d.deviceId, selected: d.deviceId === sel }, d.label || `Dispositivo ${i + 1}`))];
  $("#a-input").replaceChildren(...opts(inputs, p.inputId));
  $("#a-output").replaceChildren(...opts(outputs, p.outputId));
  $("#a-input").value = inputs.some((d) => d.deviceId === p.inputId) ? p.inputId : "default";
  $("#a-output").value = outputs.some((d) => d.deviceId === p.outputId) ? p.outputId : "default";
}

function syncPttForm() {
  syncNativePtt();
  const p = PTT.get(), f = $("#audio-form");
  for (const r of f.inputMode) r.checked = r.value === p.mode;
  $("#ptt-row").hidden = p.mode !== "ptt";
  $("#ptt-key").textContent = p.label;
  $("#ptt-key").classList.remove("listening");
  $("#ptt-release").value = p.release;
  $("#ptt-release-val").textContent = p.release + " ms";
}
function onPttModeChange() {
  const p = PTT.get();
  p.mode = $("#audio-form").inputMode.value === "ptt" ? "ptt" : "voice";
  PTT.set(p);
  PTT.held = false;
  document.body.classList.remove("ptt-held");
  applyPtt();
  syncPttForm();
  syncNativePtt();
  renderControls();
}
function choosePttKey() {
  nativePtt?.set(null);
  const b = $("#ptt-key");
  b.textContent = "Aperte uma tecla…  (Esc cancela)";
  b.classList.add("listening");
  pttCapture = (k) => {
    pttCapture = null;
    if (k) { const p = PTT.get(); PTT.set({ ...p, code: k.code, label: k.label }); }
    syncPttForm();
    syncNativePtt();
    renderControls();
  };
}

function syncAudioLabels() {
  const f = $("#audio-form");
  $("#a-gain-val").textContent = f.inputGain.value + "%";
  $("#a-out-val").textContent = f.outputVol.value + "%";
  $("#a-gate-val").textContent = f.gateDb.value + " dB";
  const dfn = f.suppression.value === "dfn";
  $("#a-dfn-opt").hidden = !DFN_OK && !dfn;
  $("#a-ns-row").hidden = !dfn;
  $("#a-nslevel-row").hidden = !dfn || f.nsAuto.checked;
  $("#a-nslevel-val").textContent = f.nsLevel.value + "%";
  $("#a-gateauto-row").hidden = !f.gate.checked;
  $("#a-gate-row").hidden = !f.gate.checked || f.gateAuto.checked;
  $("#a-hold-row").hidden = !f.gate.checked;
  $("#a-hold-val").textContent = f.gateHold.value + " ms";
  $("#a-meter-mark").hidden = !f.gate.checked;
  if (!f.gateAuto.checked) $("#a-meter-mark").style.left = ((Number(f.gateDb.value) + 80) / 60 * 100) + "%";
}

function readAudioForm() {
  const f = $("#audio-form");
  return {
    inputId: f.inputId.value,
    outputId: f.outputId.value,
    inputGain: Number(f.inputGain.value),
    suppression: f.suppression.value,
    nsAuto: f.nsAuto.checked,
    nsLevel: Number(f.nsLevel.value),
    echo: f.echo.checked,
    agc: f.agc.checked,
    gate: f.gate.checked,
    gateAuto: f.gateAuto.checked,
    gateDb: Number(f.gateDb.value),
    gateHold: Number(f.gateHold.value),
    quality: f.quality.value || "normal",
    outputVol: Number(f.outputVol.value),
  };
}

// Apply each change live; device / processing changes rebuild the mic chain.
async function onAudioChange(e) {
  const before = AudioPrefs.get();
  const next = readAudioForm();
  AudioPrefs.set(next);
  syncAudioLabels();
  const rebuild = ["inputId", "suppression", "echo", "agc", "quality"].some((k) => before[k] !== next[k])
    || micDirect(before) !== micDirect(next); // entering/leaving the direct (no Web Audio) path
  const pipe = mic.pipeline || audioDlg.temp;
  if (rebuild) {
    stopMonitor();
    if (mic.pipeline) await publishMic();
    else if (audioDlg.temp) { audioDlg.temp.stop(); audioDlg.temp = new MicPipeline(); await audioDlg.temp.start(next).catch(() => {}); }
  } else {
    // The call's mic and the "Ouvir meu microfone" one follow the sliders live.
    for (const q of [pipe, audioDlg.monitor?.pipe]) {
      if (!q) continue;
      if (before.inputGain !== next.inputGain) q.setGain(next.inputGain);
      if (before.gate !== next.gate || before.gateAuto !== next.gateAuto || before.gateDb !== next.gateDb || before.gateHold !== next.gateHold) {
        if (e?.type === "change" || before.gate !== next.gate || before.gateAuto !== next.gateAuto) q.setGate(next);
      }
      if (before.nsAuto !== next.nsAuto || before.nsLevel !== next.nsLevel) q.setNs?.(next);
    }
  }
  applyVolumes();
}

function stopMonitor() {
  const m = audioDlg.monitor;
  if (m) { m.pause(); m.srcObject = null; m.pipe?.stop(); audioDlg.monitor = null; }
  $("#a-test").textContent = "Ouvir meu microfone";
}

// Sliders apply while dragging (except the gate, rebuilt on release); everything else on "change".
$("#audio-form").addEventListener("input", (e) => { syncAudioLabels(); if (e.target.type === "range" && !["gateDb", "gateHold"].includes(e.target.name)) onAudioChange(e); });
$("#audio-form").addEventListener("change", (e) => (e.target.name === "inputMode" ? onPttModeChange() : onAudioChange(e)));
$("#ptt-key").addEventListener("click", choosePttKey);
$("#ptt-release").addEventListener("input", (e) => {
  e.stopPropagation();
  PTT.set({ ...PTT.get(), release: Number(e.target.value) });
  $("#ptt-release-val").textContent = e.target.value + " ms";
});
// Its own mic chain: the call's mic is silent while muted or with push-to-talk released.
$("#a-test").onclick = async () => {
  if (audioDlg.monitor) return stopMonitor();
  const p = AudioPrefs.get(), pipe = new MicPipeline();
  try { await pipe.start(p); } catch { pipe.stop(); return toast("Microfone indisponível."); }
  if (audioDlg.monitor || !audioDlg.raf) return pipe.stop(); // clicked twice, or the dialog closed meanwhile
  const a = new Audio();
  a.srcObject = pipe.outputStream();
  a.pipe = pipe;
  if (canPickOutput && p.outputId !== "default") a.setSinkId(p.outputId).catch(() => {});
  a.play().catch(() => {});
  audioDlg.monitor = a;
  $("#a-test").textContent = "Parar de ouvir";
};
$("#a-reset").onclick = async () => {
  AudioPrefs.set({ ...AUDIO_DEFAULTS });
  stopAudioPanel();
  await startAudioPanel();
  if (mic.pipeline) publishMic();
  applyVolumes();
};
function stopAudioPanel() {
  if (pttCapture) pttCapture(null);
  cancelAnimationFrame(audioDlg.raf);
  audioDlg.raf = 0;
  stopMonitor();
  audioDlg.temp?.stop();
  audioDlg.temp = null;
}
$("#audio-form").addEventListener("submit", (e) => e.preventDefault());
// The Som tab's fields belong to the same form (form="audio-form") but sit outside it in the page.
$("#sound-panel").addEventListener("input", (e) => { if (e.target.form?.id === "audio-form") { syncAudioLabels(); if (e.target.type === "range") onAudioChange(e); } });
$("#sound-panel").addEventListener("change", (e) => { if (e.target.form?.id === "audio-form") onAudioChange(e); });
// "Restaurar padrão" on each tab
$("#sound-reset").onclick = async () => {
  store.set("sfxJoin", "gota"); store.set("sfxLeave", "descida"); store.set("sounds", true);
  store.set("sfxVol", 40); store.set("cueVol", 40);
  for (const k of ["sfxVol", "cueVol"]) { const r = $("#pref-" + k.toLowerCase()); r.value = "40"; r.oninput(); }
  AudioPrefs.set({ ...AudioPrefs.get(), outputId: "default", outputVol: 100 });
  stopAudioPanel(); await startAudioPanel(); applyVolumes();
  $("#pref-sounds").checked = true; renderSfx();
  toast("Som voltou ao padrão.");
};
$("#theme-reset").onclick = () => { OpenCallTheme.set({ base: "escuro", accent: "#2b8cff" }); $("#theme-slot").replaceChildren(themePicker()); toast("Tema voltou ao padrão."); };
$("#app-reset").onclick = () => { store.set("autoPip", true); store.set("popupFree", false); renderAppPrefs(); toast("Ajustes voltaram ao padrão."); };
$("#a-out-test").onclick = () => { const was = S.deaf; S.deaf = false; chime("join"); S.deaf = was; };
$("#a-wizard").onclick = () => micWizard.open();

// ---------- "Configurar microfone": guided test ----------
// 1) pick the mic and see it move, 2) measure the room (silence) and your voice,
// 3) hear yourself with the suggested settings, compare, adjust, apply.
const micWizard = {
  pipe: null, raf: 0, monitor: null, step: "device", prefs: null, result: null,
  async open() {
    if (!navigator.mediaDevices?.getUserMedia) return toast("Este navegador não dá acesso ao microfone.");
    if (audioDlg.raf) stopAudioPanel(); // one mic test at a time
    this.prefs = { ...AudioPrefs.get() };
    $("#dlg-mic").showModal();
    await this.device();
  },
  close(done) {
    this.stopAll();
    if (done !== undefined) store.set("micSetup", done ? "ok" : "skip");
    if ($("#dlg-mic").open) $("#dlg-mic").close();
    if ($("#dlg-settings").open && settings.tab === "audio") startAudioPanel();
  },
  stopAll() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (this.monitor) { this.monitor.pause(); this.monitor.srcObject = null; this.monitor = null; }
    this.pipe?.stop(); this.pipe = null;
  },
  async usePipe(p) {
    const wasListening = !!this.monitor;
    this.stopAll();
    this.pipe = new MicPipeline();
    try { await this.pipe.start(p); }
    catch (e) {
      this.pipe.stop(); this.pipe = null;
      toast(e.name === "NotAllowedError" ? "Permita o acesso ao microfone no navegador." : "Microfone: " + e.message, 5000);
      return false;
    }
    if (wasListening) this.listen(true);
    return true;
  },
  meter(node, onLevel) {
    const fill = node.querySelector(".meter-fill");
    const tick = () => {
      const db = this.pipe ? this.pipe.levelDb() : -100;
      fill.style.width = Math.max(0, Math.min(100, (db + 80) / 60 * 100)) + "%";
      onLevel?.(db);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  },
  listen(on) {
    if (!on || !this.pipe) {
      if (this.monitor) { this.monitor.pause(); this.monitor.srcObject = null; this.monitor = null; }
    } else {
      const a = new Audio();
      a.srcObject = this.pipe.outputStream();
      if (canPickOutput && this.prefs.outputId !== "default") a.setSinkId(this.prefs.outputId).catch(() => {});
      a.play().catch(() => {});
      this.monitor = a;
    }
    const b = $("#mw-listen");
    if (b) { b.classList.toggle("on", !!this.monitor); b.querySelector("span").textContent = this.monitor ? "Parar de me ouvir" : "Me ouvir"; }
  },
  render(title, body, foot) {
    $("#mw-title").textContent = title;
    $("#mw-body").replaceChildren(...[].concat(body));
    $("#mw-foot").replaceChildren(...[].concat(foot));
  },
  async device() {
    this.step = "device";
    const sel = el("select", { class: "mw-select" });
    const meter = el("div", { class: "meter mw-meter" }, el("div", { class: "meter-fill" }));
    const hint = el("p", { class: "muted small" }, "Fale alguma coisa: a barra tem que se mexer. Se não mexer, escolha outro microfone.");
    this.render("1 de 3 · Escolha o microfone", [
      el("p", {}, "Vamos deixar seu microfone no ponto em 3 passos rapidinhos. Use o fone que você costuma usar nas chamadas."),
      el("label", {}, "Microfone", sel), meter, hint,
    ], [
      el("button", { type: "button", class: "ghost", onclick: () => this.close(false) }, "Pular por agora"),
      el("button", { type: "button", class: "primary", onclick: () => this.measure() }, "Próximo"),
    ]);
    if (!(await this.usePipe({ ...this.prefs, gate: false }))) return;
    const { inputs } = await listDevices();
    sel.replaceChildren(el("option", { value: "default" }, "Padrão do sistema"),
      ...inputs.filter((d) => d.deviceId && d.deviceId !== "default").map((d, i) => el("option", { value: d.deviceId }, d.label || `Microfone ${i + 1}`)));
    sel.value = inputs.some((d) => d.deviceId === this.prefs.inputId) ? this.prefs.inputId : "default";
    sel.onchange = async () => { this.prefs.inputId = sel.value; if (await this.usePipe({ ...this.prefs, gate: false })) this.meter(meter); };
    this.meter(meter);
  },
  async measure() {
    this.step = "measure";
    // Raw level: no gate, no extra gain, the browser's light processing.
    const base = { ...this.prefs, inputGain: 100, gate: false, suppression: "browser" };
    if (!(await this.usePipe(base))) return;
    const meter = el("div", { class: "meter mw-meter" }, el("div", { class: "meter-fill" }));
    const bar = el("div", { class: "mw-progress" }, el("i"));
    const say = el("p", { class: "mw-say" });
    const tip = el("p", { class: "muted small" });
    this.render("2 de 3 · Medindo o ambiente e a sua voz", [say, tip, meter, bar], [
      el("button", { type: "button", class: "ghost", onclick: () => this.device() }, "Voltar"),
    ]);
    const quiet = [], voice = [];
    let phase = quiet;
    this.meter(meter, (db) => phase.push(db));
    const run = (ms) => new Promise((r) => {
      const t0 = performance.now(), i = bar.querySelector("i");
      const step = () => {
        if (this.step !== "measure") return r(false);
        const k = Math.min(1, (performance.now() - t0) / ms);
        i.style.width = k * 100 + "%";
        if (k < 1) requestAnimationFrame(step); else r(true);
      };
      step();
    });
    say.textContent = "Fique em silêncio…";
    tip.textContent = "Estamos ouvindo só o barulho do lugar (ventilador, rua, teclado).";
    if (!(await run(3000))) return;
    phase = voice;
    say.textContent = "Agora fale normal: “Testando o Callz, um, dois, três, quatro, cinco.”";
    tip.textContent = "Fale do jeito que você fala na chamada, nem gritando nem baixinho.";
    if (!(await run(5000))) return;
    phase = [];
    this.result = this.suggest(quiet, voice);
    this.tune();
  },
  suggest(quiet, voice) {
    const sorted = (a) => a.filter((x) => x > -100).sort((x, y) => x - y);
    const q = sorted(quiet), v = sorted(voice);
    const pick = (a, k) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * k))] : -100);
    const noise = pick(q, 0.5), speech = pick(v, 0.9);
    const ok = v.length > 10 && speech - noise >= 10;
    // Aim the voice peaks near -20 dBFS.
    let gain = ok ? Math.round(100 * 10 ** ((-20 - speech) / 20) / 5) * 5 : 100;
    gain = Math.max(50, Math.min(200, gain));
    const shift = 20 * Math.log10(gain / 100);
    const n = noise + shift, s = speech + shift;
    const level = n < -60 ? "baixo" : n < -48 ? "médio" : "alto";
    const gateOn = ok && n > -66;
    const gateDb = Math.max(-75, Math.min(-25, Math.round(n + 0.4 * (s - n))));
    return {
      ok, noise: n, speech: s, level,
      // Like Discord/TeamSpeak: AI suppression when the room is noisy, a gate that follows the
      // room by itself, a longer hold so word endings aren't cut, and no automatic gain
      // (it raised the room noise between words and could turn the system mic level down).
      prefs: {
        inputGain: gain, agc: !ok,
        suppression: level === "alto" ? (DFN_OK ? "dfn" : "rnnoise") : level === "médio" ? "rnnoise" : "browser",
        nsAuto: true, gate: gateOn, gateAuto: true, gateDb: gateOn ? gateDb : this.prefs.gateDb, gateHold: 600,
      },
    };
  },
  async tune() {
    this.step = "tune";
    const r = this.result;
    Object.assign(this.prefs, r.prefs);
    const p = this.prefs;
    const meter = el("div", { class: "meter mw-meter" }, el("div", { class: "meter-fill" }), el("div", { class: "meter-mark" }));
    const mark = meter.querySelector(".meter-mark");
    const chips = el("div", { class: "mw-chips" });
    const drawChips = () => chips.replaceChildren(
      el("span", { class: "chip" }, "Volume ", el("b", {}, p.inputGain + "%")),
      el("span", { class: "chip" }, "Barulho do lugar ", el("b", {}, r.level)),
      el("span", { class: "chip" }, "Ruído ", el("b", {}, { browser: "padrão", rnnoise: "IA leve", dfn: "IA forte", off: "desligado" }[p.suppression])),
      el("span", { class: "chip" }, "Gate ", el("b", {}, p.gate ? (p.gateAuto !== false ? "automático" : p.gateDb + " dB") : "desligado")));
    const seg = (name, opts, onPick) => el("div", { class: "mw-seg" }, opts.map(([v, label]) => {
      const b = el("button", { type: "button", class: p[name] === v ? "on" : "", onclick: async () => { p[name] = v; onPick?.(); await this.usePipe(p); this.meter(meter, markGate); this.tune.redraw(); } }, label);
      return b;
    }));
    const gainIn = el("input", { type: "range", min: 50, max: 200, step: 5, value: p.inputGain });
    const gainVal = el("span", { class: "val" }, p.inputGain + "%");
    gainIn.oninput = () => { p.inputGain = Number(gainIn.value); gainVal.textContent = p.inputGain + "%"; this.pipe?.setGain(p.inputGain); drawChips(); };
    gainIn.onchange = async () => { await this.usePipe(p); this.meter(meter, markGate); };
    const gateIn = el("input", { type: "range", min: -80, max: -20, step: 1, value: p.gateDb });
    const gateVal = el("span", { class: "val" }, p.gateDb + " dB");
    gateIn.oninput = () => { p.gateDb = Number(gateIn.value); gateVal.textContent = p.gateDb + " dB"; drawChips(); markGate(); };
    gateIn.onchange = () => this.pipe?.setGate(p);
    const gateRow = el("label", {}, "Sensibilidade do gate ", gateVal, gateIn);
    const markGate = (db) => {
      mark.hidden = !p.gate;
      const gi = this.pipe?.gateInfo, auto = p.gateAuto !== false;
      const at = auto && gi ? gi.openAt : p.gateDb;
      mark.style.left = Math.max(0, Math.min(100, (at + 80) / 60 * 100)) + "%";
      if (db !== undefined) meter.querySelector(".meter-fill").classList.toggle("closed", p.gate && (gi ? !gi.open : db < p.gateDb));
    };
    const body = () => [
      el("p", {}, r.ok ? "Pronto! Ajustamos assim. Clique em “Me ouvir”, fale e compare as opções de ruído até ficar bom pra você."
        : "Não deu pra ouvir bem a sua voz. Confira se o microfone certo está escolhido e refaça o teste, ou ajuste na mão aqui embaixo."),
      chips,
      el("button", { type: "button", class: "mw-listen", id: "mw-listen", onclick: () => this.listen(!this.monitor) }, icon("head"), el("span", {}, "Me ouvir")),
      meter,
      el("label", {}, "Volume do microfone ", gainVal, gainIn),
      el("div", { class: "mw-label" }, "Supressão de ruído"),
      seg("suppression", [["browser", "Padrão"], ["rnnoise", "IA leve"], ...(DFN_OK ? [["dfn", "IA forte"]] : []), ["off", "Desligada"]], drawChips),
      el("div", { class: "mw-label" }, "Noise gate (corta o som quando você não fala)"),
      seg("gate", [[false, "Desligado"], [true, "Ligado"]], drawChips),
      p.gate ? seg("gateAuto", [[true, "Sensibilidade automática"], [false, "Manual"]], drawChips) : null,
      p.gate && p.gateAuto === false ? gateRow : null,
      el("p", { class: "muted small" }, "Dica: use fone de ouvido para se ouvir, senão o som da caixa volta pro microfone."),
    ];
    this.tune.redraw = () => { drawChips(); $("#mw-body").replaceChildren(...body().filter(Boolean)); this.listen(!!this.monitor); markGate(); };
    this.render("3 de 3 · Ouça e ajuste", [], [
      el("button", { type: "button", class: "ghost", onclick: () => this.measure() }, "Refazer o teste"),
      el("button", { type: "button", class: "primary", onclick: () => this.apply() }, "Aplicar"),
    ]);
    this.tune.redraw();
    if (await this.usePipe(p)) this.meter(meter, markGate);
  },
  async apply() {
    const next = { ...AudioPrefs.get(), ...this.prefs };
    AudioPrefs.set(next);
    this.close(true);
    if (mic.pipeline) await publishMic();
    applyVolumes();
    toast("Microfone configurado.");
  },
};
$("#mw-close").append(icon("x"));
$("#mw-close").onclick = () => micWizard.close(store.get("micSetup") ? undefined : false);
$("#dlg-mic").addEventListener("cancel", (e) => { e.preventDefault(); $("#mw-close").click(); });

// ---------- settings window ----------
const settings = { tab: "audio" };
document.querySelectorAll("#dlg-settings [data-icon]").forEach((s) => s.append(icon(s.dataset.icon)));
$("#set-close").append(icon("x"));
function openSettings(tab = settings.tab) {
  hideMenu();
  const dlg = $("#dlg-settings");
  if (!dlg.open) dlg.showModal();
  showSettingsTab(tab);
}
function showSettingsTab(tab) {
  settings.tab = tab;
  document.querySelectorAll("#dlg-settings .set-nav [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll("#dlg-settings [data-panel]").forEach((p) => p.hidden = p.dataset.panel !== tab);
  if (tab === "audio" || tab === "sound") startAudioPanel(); else stopAudioPanel();
  if (tab === "sound") $("#pref-sounds").checked = store.get("sounds", true) !== false;
  if (tab === "account") renderAccount();
  if (tab === "app") renderAppPrefs();
  if (tab === "theme") $("#theme-slot").replaceChildren(themePicker());
  if (tab === "sound") renderSfx();
  if (tab === "updates") { renderUpdates(); checkUpdates(true); }
}
document.querySelectorAll("#dlg-settings .set-nav [data-tab]").forEach((b) => b.onclick = () => showSettingsTab(b.dataset.tab));
$("#set-close").onclick = () => $("#dlg-settings").close();
$("#dlg-settings").addEventListener("close", stopAudioPanel);
// A click on the dimmed area around the window closes it.
$("#dlg-settings").addEventListener("pointerdown", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
// Desktop app only: the X just minimizes, this closes it for real.
// Desktop app (1.1.8+): start with the computer.
if (window.OpenCallDesktop?.autostart) {
  $("#row-autostart").hidden = false;
  $("#pref-autostart").onchange = async (e) => { e.target.checked = await window.OpenCallDesktop.autostart.set(e.target.checked); };
}
$("#set-logout").onclick = async () => { $("#dlg-settings").close(); await api("POST", "/logout").catch(() => {}); hardLogout(); };

function renderAccount() {
  $("#acct-avatar").replaceWith(Object.assign(avatar(S.me.display_name, "u" + S.me.id), { id: "acct-avatar", className: "avatar xl" }));
  $("#acct-name").textContent = S.me.display_name;
  $("#acct-user").textContent = "@" + S.me.username + (S.me.is_admin ? " · administrador" : "");
  const f = $("#acct-form");
  f.display_name.value = S.me.display_name;
  f.username.value = S.me.username;
  f.username.disabled = !!S.me.protected;
  $("#acct-login-hint").textContent = S.me.protected ? "administrador geral: não pode ser trocado" : "o que você digita para entrar";
  f.email.value = S.me.email || "";
  f.current.value = "";
  $("#acct-error").textContent = "";
  syncAccountForm();
}
// The current password is asked only when the login or the e-mail changes.
function syncAccountForm() {
  const f = $("#acct-form");
  const login = f.username.value.trim().toLowerCase() !== S.me.username;
  const mail = f.email.value.trim().toLowerCase() !== (S.me.email || "").toLowerCase();
  const name = f.display_name.value.trim() !== S.me.display_name;
  $("#acct-cur-row").hidden = !(login || mail);
  $("#acct-save").disabled = !(login || mail || name);
}
$("#acct-form").addEventListener("input", syncAccountForm);
$("#acct-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.currentTarget, body = {};
  if (f.display_name.value.trim() !== S.me.display_name) body.display_name = f.display_name.value.trim();
  if (f.username.value.trim().toLowerCase() !== S.me.username) body.username = f.username.value.trim();
  if (f.email.value.trim().toLowerCase() !== (S.me.email || "").toLowerCase()) body.email = f.email.value.trim();
  if (body.username !== undefined || body.email !== undefined) {
    if (!f.current.value) { $("#acct-error").textContent = "Digite sua senha atual."; f.current.focus(); return; }
    body.current = f.current.value;
  }
  $("#acct-save").disabled = true;
  try {
    S.me = await api("PATCH", "/me", body);
    $("#me-name").textContent = S.me.display_name;
    renderAccount();
    refreshState();
    toast(body.username ? `Pronto. Agora você entra com o usuário "${S.me.username}".` : "Conta atualizada.");
  } catch (err) {
    $("#acct-error").textContent = err.message;
    syncAccountForm();
  }
});
function renderAppPrefs() {
  if (window.OpenCallDesktop?.autostart) $("#pref-autostart").checked = !!window.OpenCallDesktop.autostart.get();
  $("#pref-sounds").checked = store.get("sounds", true) !== false;
  $("#pref-autopip").checked = store.get("autoPip", true) !== false;
  $("#pref-popfree").checked = !!store.get("popupFree", false);
  $("#row-popfree").hidden = !DPIP;
  $("#row-autopip").hidden = !CAN_PIP;
  $("#row-getapp").hidden = IN_APP;
}
$("#acct-pass").onclick = () => changePassword();
$("#pref-sfx-live").checked = store.get("sfxLive", true) !== false;
$("#pref-sfx-live").onchange = (e) => { store.set("sfxLive", e.target.checked); if (e.target.checked) { liveChimeAt.t = 0; liveChime(true); } };
$("#pref-sounds").onchange = (e) => { store.set("sounds", e.target.checked); if (e.target.checked) chime("join"); };
$("#pref-voicecues").checked = store.get("voiceCues", true) !== false;
$("#pref-voicelang").value = cueVoice();
$("#pref-voicecues").onchange = (e) => { store.set("voiceCues", e.target.checked); if (e.target.checked) voiceCue("micOn"); };
$("#pref-voicelang").onchange = (e) => { store.set("voiceLang", e.target.value); voiceCue("micOff", true); };
$("#voice-play").append(icon("play"));
{ // ▶ alterna as frases a cada clique, para ouvir todas
  const frases = ["micOff", "micOn", "soundOff", "soundOn"]; let i = 0;
  $("#voice-play").onclick = () => voiceCue(frases[i++ % frases.length], true);
}
for (const [id, k, testar] of [["pref-sfxvol", "sfxVol", () => playSfx(SFX[sfxPick("join")]?.[1] || SFX.gota[1])], ["pref-cuevol", "cueVol", () => voiceCue("micOff", true)]]) {
  const r = $("#" + id), n = $("#" + id + "-n");
  const mostra = () => { n.textContent = r.value + "%"; n.classList.toggle("boosted", Number(r.value) > 100); };
  r.value = String(Math.round(prefVol(k) * 100)); mostra();
  r.oninput = () => { store.set(k, Number(r.value)); mostra(); };
  r.onchange = testar; // ao soltar, toca para conferir a altura
}
$("#pref-voicerate").value = String(cueRate());
if (!$("#pref-voicerate").value) $("#pref-voicerate").value = "1.15";
$("#pref-voicerate").onchange = (e) => { store.set("voiceRate", Number(e.target.value)); voiceCue("micOn", true); };
$("#pref-autopip").onchange = (e) => store.set("autoPip", e.target.checked);
$("#pref-popfree").onchange = (e) => store.set("popupFree", e.target.checked);

// ---------- screen sharing ----------
const QUALITY = {
  "720p30": { w: 1280, h: 720, fps: 30, kbps: 1700, hint: "detail", layers: [[640, 360, 450, 30]] },
  // A single light copy: every extra layer is encoded in software next to the full one,
  // and with a 720p60 middle layer the sender's CPU gave out and 1080p60 fell to 720p.
  "1080p60": { w: 1920, h: 1080, fps: 60, kbps: 8000, hint: "motion", layers: [[640, 360, 600, 30]] },
};

async function startShare() {
  if (!S.room || !S.channel) return;
  if (!navigator.mediaDevices?.getDisplayMedia) return toast("Este navegador não permite compartilhar a tela.");
  await S.stopping; // the previous share may still be shutting down
  const streamer = currentStreamer();
  if (streamer) return toast(`${streamer.name} já está transmitindo nesta sala.`);

  const dlg = $("#dlg-screen");
  // Without restrictOwnAudio the shared sound would carry the call itself back to everyone.
  const linuxApp = !!window.OpenCallDesktop?.systemAudio;
  const canExcludeCall = linuxApp || !!navigator.mediaDevices.getSupportedConstraints?.().restrictOwnAudio;
  $("#screen-hint").textContent = linuxApp
    ? "O som do computador vai junto, sem a voz da chamada."
    : /firefox/i.test(navigator.userAgent)
    ? "O Firefox não transmite o som do computador. Para enviar o som, use Chrome, Edge ou Brave."
    : canExcludeCall
      ? "Para enviar o som, marque \"Compartilhar áudio\" na janela de escolha da tela. O som da própria chamada não vai junto."
      : "Seu navegador manda junto o som da chamada (os outros ouvem eco). Use fone de ouvido ou atualize o Chrome/Edge antes de transmitir com som.";
  if (!canExcludeCall) dlg.querySelector("input[name=audio]").checked = false;
  dlg.returnValue = "";
  dlg.showModal();
  const ok = await new Promise((r) => dlg.addEventListener("close", () => r(dlg.returnValue === "ok"), { once: true }));
  if (!ok) return;
  const f = dlg.querySelector("form");
  const q = QUALITY[f.q.value];
  const withAudio = f.audio.checked;

  const ch = S.channel;
  await S.releasing; // a release still in flight would revoke the new claim
  try { await api("POST", `/channels/${ch.id}/screen/claim`); }
  catch (e) { return toast(e.message); }
  await waitForPermission(3);

  try {
    await publishScreen(q, withAudio);
    S.sharing = true;
    toast(`Transmitindo sua tela (${f.q.value.replace("p", "p · ")} fps${withAudio ? ", com som" : ""})`);
    renderControls();
    renderTiles();
  } catch (e) {
    stopCapture();
    api("POST", `/channels/${ch.id}/screen/release`).catch(() => {});
    if (e.name !== "NotAllowedError" && e.name !== "AbortError") toast("Não foi possível transmitir: " + e.message);
  }
}

// Capture is done here rather than by the SDK so the audio constraints can be set:
// exclude this page's own audio (otherwise everyone hears the call echoed back)
// and skip voice processing, which ruins music and game sound.
const share = { stream: null };

async function publishScreen(q, withAudio) {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps, max: q.fps } },
    audio: withAudio ? {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false,
      channelCount: 2, sampleRate: 48000,
      restrictOwnAudio: true, suppressLocalAudioPlayback: false,
    } : false,
    systemAudio: withAudio ? "include" : "exclude",
    selfBrowserSurface: "exclude",
    surfaceSwitching: "include",
    monitorTypeSurfaces: "include",
  });
  share.stream = stream;
  const lp = S.room.localParticipant;
  const [v] = stream.getVideoTracks();
  v.contentHint = q.hint;
  v.addEventListener("ended", () => stopShare()); // the browser's own "Stop sharing" button
  await lp.publishTrack(new LK.LocalVideoTrack(v, undefined, true), {
    source: Track.Source.ScreenShare,
    // VP8 everywhere: H.264 with a VP8 backup left viewers without H.264 on a black screen
    // (LiveKit 1.13 never asked the sender for the backup), so no codec games here.
    videoCodec: "vp8",
    simulcast: true,
    screenShareEncoding: { maxBitrate: q.kbps * 1000, maxFramerate: q.fps },
    // Lighter copies for viewers whose connection can't take the full one: the server
    // switches each viewer between them by their bandwidth, so a weak connection gets a
    // smaller picture that keeps moving instead of a frozen one.
    screenShareSimulcastLayers: q.layers.map(([w, h, kbps, fps]) => new LK.VideoPreset(w, h, kbps * 1000, fps)),
    // Fluidity first: under pressure lower the resolution, never the frame rate.
    degradationPreference: "maintain-framerate",
  });
  if (withAudio && !stream.getAudioTracks().length && window.OpenCallDesktop?.systemAudio) {
    const t = await linuxSystemAudio().catch((e) => { console.warn("som do computador:", e); return null; });
    if (t && share.stream === stream) stream.addTrack(t); // stopCapture stops it with the rest
    else t?.stop();
  }
  const [a] = stream.getAudioTracks();
  if (a) {
    await lp.publishTrack(new LK.LocalAudioTrack(a, undefined, true), {
      source: Track.Source.ScreenShareAudio, forceStereo: true, dtx: false, red: false,
      audioPreset: { maxBitrate: 128000 },
    });
  } else if (withAudio) {
    dialog({
      title: "Sua live está sem som",
      body: /Windows/.test(navigator.userAgent) && !window.OpenCallDesktop
        ? "O navegador só envia o som se você escolher \"Tela inteira\" e marcar \"Compartilhar áudio do sistema\" (ao escolher \"Janela\" ele não manda som). Pare e transmita de novo assim, ou use o app Callz para Windows, que envia o som sozinho."
        : "Para enviar o som, pare e transmita de novo marcando \"Compartilhar áudio\" na janela de escolha da tela. No Linux, o navegador só envia som ao compartilhar uma aba.",
      ok: "Entendi",
    });
  }
}

// The Linux app makes a private "OpenCall-Live" input that gets every app's
// sound except the call; it is recorded like a microphone, untouched.
async function linuxSystemAudio() {
  const label = await window.OpenCallDesktop.systemAudio.start();
  if (!label) return null;
  // The new input takes a moment to show up in the device list.
  for (let i = 0; i < 20; i++) {
    const dev = (await navigator.mediaDevices.enumerateDevices())
      .find((d) => d.kind === "audioinput" && d.label.includes(label));
    if (dev) {
      const s = await navigator.mediaDevices.getUserMedia({ audio: {
        deviceId: { exact: dev.deviceId },
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        channelCount: 2, sampleRate: 48000,
      } });
      return s.getAudioTracks()[0];
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  window.OpenCallDesktop.systemAudio.stop();
  return null;
}

// Stops one capture; never a newer one started while an old stop was still finishing.
function stopCapture(stream = share.stream) {
  stream?.getTracks().forEach((t) => t.stop());
  if (stream) window.OpenCallDesktop?.systemAudio?.stop();
  if (share.stream === stream) share.stream = null;
}

function stopShare() {
  if (S.sharing && !S.stopping) liveChime(false);
  S.stopping ||= (async () => {
    const stream = share.stream;
    if (S.room) {
      const lp = S.room.localParticipant;
      for (const src of [Track.Source.ScreenShare, Track.Source.ScreenShareAudio]) {
        const pub = lp.getTrackPublication(src);
        if (pub?.track) await lp.unpublishTrack(pub.track, true).catch(() => {});
      }
    }
    stopCapture(stream);
    onMyShareEnded();
  })().finally(() => { S.stopping = null; });
  return S.stopping;
}

function onMyShareEnded(byServer = false) {
  stopCapture(); // also clears the browser's "sharing your screen" indicator after an admin stop
  if (!S.sharing) return;
  S.sharing = false;
  if (!byServer && S.channel) S.releasing = api("POST", `/channels/${S.channel.id}/screen/release`).catch(() => {});
  renderControls();
  renderTiles();
  refreshState();
}

function currentStreamer() {
  if (!S.room) return null;
  for (const p of S.room.remoteParticipants.values()) {
    for (const pub of p.trackPublications.values()) if (pub.source === Track.Source.ScreenShare) return p;
  }
  return null;
}

function videoEl(track) {
  const v = track.attach();
  v.muted = true;
  v.playsInline = true;
  return v;
}

// ---------- the live (stage) ----------
// One frame (#stage-frame) shows the live. Normally it sits on the stage; in a
// small window it moves into the streamer's card. It always takes the shape of
// the picture itself (black bars inside the picture cropped away), so there are
// no black borders, and its controls float over the picture and fade out.
const stage = {
  video: null,
  who: null,          // identity of the streamer being watched
  pub: null,
  crop: { t: 0, r: 0, b: 0, l: 0 },
  hist: [],
  scanT: 0,
  idleT: 0,
  autoPip: false,     // PiP opened by minimizing (closed again on restore)
};
const ui = { compact: false, forceStage: false, focus: false, lobby: false };
const CAN_PIP = !!document.pictureInPictureEnabled && !/Android/i.test(navigator.userAgent);
const CAN_CROP = !!window.CSS?.supports?.("object-view-box", "inset(1% 1% 1% 1%)");

function attachStage(track, participant, pub) {
  exitPip();
  const v = videoEl(track);
  v.disablePictureInPicture = !CAN_PIP;
  v.addEventListener("loadedmetadata", fitStage);
  v.addEventListener("resize", () => { stage.hist = []; fitStage(); });
  v.addEventListener("enterpictureinpicture", () => { $("#stage-frame").classList.add("in-pip"); renderStageButtons(); });
  v.addEventListener("leavepictureinpicture", () => { $("#stage-frame").classList.remove("in-pip"); stage.autoPip = false; renderStageButtons(); });
  stage.video = v;
  stage.who = participant.identity;
  stage.pub = pub || null;
  stage.crop = { t: 0, r: 0, b: 0, l: 0 };
  stage.hist = [];
  $("#stage-video").replaceChildren(v);
  $("#stage-label").textContent = participant.name || "Alguém";
  // Always the full-quality layer: the frame is shown as large as possible.
  try { pub?.setVideoQuality?.(LK.VideoQuality.HIGH); } catch {}
  clearInterval(stage.scanT);
  if (CAN_CROP) stage.scanT = setInterval(scanBars, 1500);
  showStage(true);
  wakeControls();
}

function detachStage() {
  exitPip();
  clearInterval(stage.scanT);
  stage.video = stage.who = stage.pub = null;
  $("#stage-video").replaceChildren();
  $("#stage-frame").classList.remove("in-pip");
  queueMicrotask(renderMembers);
}

// Width/height of what is actually shown (video minus the cropped bars).
function fitStage() {
  const v = stage.video, c = stage.crop;
  if (!v || !v.videoWidth || !v.videoHeight) return;
  const w = v.videoWidth * (1 - c.l - c.r), h = v.videoHeight * (1 - c.t - c.b);
  $("#stage-frame").style.setProperty("--ar", (w / h).toFixed(4));
  const pct = (x) => (x * 100).toFixed(2) + "%";
  v.style.objectViewBox = CAN_CROP && (c.t || c.r || c.b || c.l) ? `inset(${pct(c.t)} ${pct(c.r)} ${pct(c.b)} ${pct(c.l)})` : "";
}

// Black bars inside the picture (a 4:3 game or a letterboxed film on a 16:9
// screen): sampled from a tiny copy of the frame. A side counts as a bar only
// if it stayed black in every recent sample, and bars must be even on both
// sides, so a dark scene doesn't make the picture jump.
const barCanvas = document.createElement("canvas");
function scanBars() {
  const v = stage.video;
  if (!v || v.readyState < 2 || document.hidden || !v.videoWidth) return;
  const W = 192, H = 108;
  barCanvas.width = W; barCanvas.height = H;
  const g = barCanvas.getContext("2d", { willReadFrequently: true });
  try { g.drawImage(v, 0, 0, W, H); } catch { return; }
  const d = g.getImageData(0, 0, W, H).data;
  const lum = (x, y) => { const i = (y * W + x) * 4; return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; };
  const DARK = 26;
  const rowDark = (y) => { for (let x = 0; x < W; x++) if (lum(x, y) > DARK) return false; return true; };
  const colDark = (x) => { for (let y = 0; y < H; y++) if (lum(x, y) > DARK) return false; return true; };
  let t = 0, b = 0, l = 0, r = 0;
  while (t < H && rowDark(t)) t++;
  if (t === H) return; // fully black frame: says nothing
  while (b < H && rowDark(H - 1 - b)) b++;
  while (l < W && colDark(l)) l++;
  while (r < W && colDark(W - 1 - r)) r++;
  // The last dark row may be half picture after the downscale: keep half of it.
  const f = (n, size) => (n > 1 ? (n - 0.5) / size : 0);
  stage.hist.push({ t: f(t, H), b: f(b, H), l: f(l, W), r: f(r, W) });
  if (stage.hist.length > 4) stage.hist.shift();
  if (stage.hist.length < 3) return;
  const min = (k) => Math.min(...stage.hist.map((s) => s[k]));
  let n = { t: min("t"), b: min("b"), l: min("l"), r: min("r") };
  const even = (a, c) => Math.abs(a - c) < 0.03 && Math.min(a, c) >= 0.025;
  if (!even(n.t, n.b)) n.t = n.b = 0; else n.t = n.b = Math.min(n.t, n.b, 0.3);
  if (!even(n.l, n.r)) n.l = n.r = 0; else n.l = n.r = Math.min(n.l, n.r, 0.3);
  const c = stage.crop;
  if (["t", "b", "l", "r"].some((k) => Math.abs(n[k] - c[k]) > 0.01)) { stage.crop = n; fitStage(); }
}

// Tells the server (and so everyone) whether this user has the live open.
function reportWatching(on) {
  if (S.watching === on || !S.channel) return;
  api("POST", `/channels/${S.channel.id}/watching`, { watching: on }).catch(() => {});
  const me = S.room?.localParticipant.identity;
  const p = S.channels.find((c) => c.id === S.channel.id)?.participants.find((x) => x.identity === me);
  if (p) p.watching = on;
}

function setWatching(on) {
  reportWatching(on);
  S.watching = on;
  // Silence right now (or sound back): the subscription change below only
  // lands after a round trip to the server.
  applyVolumes();
  const p = currentStreamer();
  if (p) {
    for (const pub of p.trackPublications.values()) {
      if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) pub.setSubscribed(on);
      if (pub.source === Track.Source.ScreenShare && on && pub.track) attachStage(pub.track, p, pub);
      if (pub.source === Track.Source.ScreenShareAudio && on && pub.track) playAudio(pub.track, pub, p);
    }
  }
  if (!on) { detachStage(); showStage(false); }
  renderWatchOffer();
  renderMembers();
}

function showStage(on) {
  queueMicrotask(renderControls);
  const fr = $("#stage-frame");
  if (!on) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    detachStage();
    setFocus(false);
  }
  placeFrame(on);
  renderWatchOffer();
  renderStageButtons();
  if (!on) fr.classList.remove("idle");
  if (S.room) renderTiles();
}

// Where the frame lives: the stage, or the streamer's card in a small window.
function placeFrame(on = !!stage.video) {
  if (popup.win) { $("#stage").hidden = !on; $("#call").classList.remove("live-only"); return; }
  const fr = $("#stage-frame");
  if (document.fullscreenElement === fr) return;
  const card = on && ui.compact && !ui.forceStage && !ui.focus
    ? document.querySelector(`#tiles .tile.player .player-slot`) : null;
  const host = card || $("#stage");
  if (fr.parentNode !== host) host.append(fr);
  $("#stage").hidden = !on || !!card;
  // Watching on a big enough window: the live takes the cards' place.
  $("#call").classList.toggle("live-only", on && !card && !ui.compact);
}

// "N assistindo" beside AO VIVO; hovering it lists who.
function renderWatchers() {
  const ch = S.channel && S.channels.find((c) => c.id === S.channel.id);
  const sp = currentStreamer();
  const streamer = sp?.identity;
  // The streamer sent no sound: say so, so nobody hunts for a volume problem.
  const silent = !!sp && ![...sp.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShareAudio);
  $("#stage-nosound").hidden = !silent;
  const who = (ch?.participants || []).filter((p) => p.watching && p.identity !== streamer);
  const box = $("#stage-watchers");
  box.hidden = !ch || !streamer;
  if (box.hidden) return;
  $("#watchers-count").replaceChildren(icon("eye"), `${who.length} assistindo`);
  $("#watchers-list").replaceChildren(...(who.length
    ? who.map((p) => el("div", { class: "w" }, avatar(p.name || p.identity, p.identity), el("span", {}, p.name || p.identity)))
    : [el("div", { class: "none" }, "Ninguém assistindo ainda")]));
}

function renderWatchOffer() {
  renderControls();
  renderWatchers();
  // The offer to watch lives on the streamer's card ("Assistir"), not in a bar on top.
  $("#watch-offer").hidden = true;
}

function renderStageButtons() {
  const fr = $("#stage-frame");
  const fs = document.fullscreenElement === fr;
  $("#btn-full").replaceChildren(icon(fs ? "fullExit" : "full"));
  $("#btn-full").title = fs ? "Sair da tela cheia (Esc)" : "Tela cheia (F)";
  const floating = !!(document.pictureInPictureElement || popup.win);
  $("#btn-pip").hidden = !CAN_PIP && !CAN_POPUP;
  $("#btn-pip").replaceChildren(icon(floating ? "zoomOut" : "pip"));
  $("#btn-pip").classList.toggle("active", floating);
  $("#btn-pip").title = floating ? "Voltar a live para a janela principal" : "Abrir em janela separada (P)";
  for (const b of [$("#btn-focus")]) {
    b.replaceChildren(icon(ui.focus ? "zoomOut" : "zoomIn"));
    b.classList.toggle("active", ui.focus);
    b.title = ui.focus ? "Mostrar participantes e controles" : "Modo foco: esconder participantes e controles";
  }
  $("#btn-focus").hidden = fs;
  $("#btn-fill").replaceChildren(icon("fill"));
  $("#btn-fill").classList.toggle("active", fr.classList.contains("fill"));
  $("#btn-fill").title = fr.classList.contains("fill") ? "Voltar ao formato original (com faixas pretas)" : "Esticar para a tela toda (sem cortar nada)";
}

// Focus: only the live, as large as the window allows.
function setFocus(on) {
  ui.focus = !!on && !!stage.video;
  $("#call").classList.toggle("focus", ui.focus);
  // Focus starts with rooms and members closed; their buttons still open them,
  // and leaving focus brings back how they were.
  if (ui.focus !== $("#app-view").classList.contains("focus-mode")) {
    $("#app-view").classList.toggle("focus-mode", ui.focus);
    setRoomsVisible(!ui.focus && store.get("rooms", true));
    setMembersVisible(!ui.focus && !NARROW.matches && store.get("members", true));
  }
  placeFrame();
  renderStageButtons();
  wakeControls();
}

// Controls over the picture fade out after a moment without the mouse.
function wakeControls() {
  const fr = $("#stage-frame");
  fr.classList.remove("idle");
  clearTimeout(stage.idleT);
  stage.idleT = setTimeout(() => {
    if (fr.querySelector(".ov-bottom:hover")) return wakeControls();
    if (stage.video) fr.classList.add("idle");
  }, 2600);
}
$("#stage-frame").addEventListener("pointermove", wakeControls);
$("#stage-frame").addEventListener("pointerdown", wakeControls);
$("#stage-frame").addEventListener("click", (e) => e.stopPropagation()); // inside a card: no participant menu
$("#stage-frame").addEventListener("contextmenu", (e) => e.stopPropagation());

async function toggleFullscreen() {
  const fr = $("#stage-frame");
  if (popup.win) {
    if (popup.kind !== "window") return;
    const d = popup.win.document;
    if (d.fullscreenElement) return d.exitFullscreen().catch(() => {});
    return fr.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  }
  if (document.fullscreenElement) return document.exitFullscreen().catch(() => {});
  ui.forceStage = true;
  placeFrame();
  try { await fr.requestFullscreen({ navigationUI: "hide" }); }
  catch { ui.forceStage = false; placeFrame(); }
}
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) { ui.forceStage = false; $("#stage-frame").classList.remove("fill"); placeFrame(); }
  else $("#stage-frame").classList.toggle("fill", false);
  renderStageButtons();
  wakeControls();
});

async function togglePip() {
  if (popup.win) return closePopup();
  if (CAN_POPUP && !document.pictureInPictureElement && await openPopup(true)) return;
  if (document.pictureInPictureElement) return exitPip();
  if (!stage.video || !CAN_PIP) return;
  try { await stage.video.requestPictureInPicture(); }
  catch (e) { toast("Não foi possível abrir a janela flutuante: " + e.message); }
}
function exitPip() {
  if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
  closePopup();
}

// Pop-up: the whole player in its own window. Browser: "pip" stays on top but the
// browser caps its size; "window" is free. Desktop app (1.1.20+): free and on top
// (older desktop apps refuse the window, and the plain floating video is used).
const DPIP = !!window.documentPictureInPicture;
const CAN_POPUP = !/Android/i.test(navigator.userAgent) && (DPIP || !!window.OpenCallDesktop);
const popFree = () => !DPIP || store.get("popupFree", false);
function popupSize(fr) {
  const ar = parseFloat(getComputedStyle(fr).getPropertyValue("--ar")) || 16 / 9;
  const w = Math.max(420, Math.min(960, Math.round(screen.availWidth * 0.42)));
  return [w, Math.round(w / ar)];
}
function openFreeWindow(from, fr, max = false) {
  if (max) {
    const sc = from.screen;
    return from.open("", "oc-live", `popup,left=${sc.availLeft ?? 0},top=${sc.availTop ?? 0},width=${sc.availWidth},height=${sc.availHeight}`);
  }
  const [w, h] = popupSize(fr);
  return from.open("", "oc-live", `popup,width=${w},height=${h}`);
}
// Fills the screen the window is on (the second monitor too); again restores it.
function toggleMaximize() {
  if (!popup.win) return;
  if (popup.kind === "pip") return popupToFree(true);
  const w = popup.win, sc = w.screen;
  const full = Math.abs(w.outerWidth - sc.availWidth) < 8 && Math.abs(w.outerHeight - sc.availHeight) < 8;
  if (full && popup.restore) {
    const [x, y, ww, hh] = popup.restore;
    popup.restore = null;
    w.resizeTo(ww, hh); w.moveTo(x, y);
  } else {
    popup.restore = [w.screenX, w.screenY, w.outerWidth, w.outerHeight];
    w.moveTo(sc.availLeft ?? 0, sc.availTop ?? 0);
    w.resizeTo(sc.availWidth, sc.availHeight);
  }
}
async function openPopup(quiet = false) {
  if (popup.win) return true;
  const fr = $("#stage-frame");
  if (!stage.video || !fr) return false;
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  const kind = popFree() ? "window" : "pip";
  let win;
  if (kind === "window") {
    win = openFreeWindow(window, fr);
    if (!win) { if (!quiet) toast("O navegador bloqueou a janela. Permita pop-ups para este site."); return false; }
  } else {
    const [w, h] = popupSize(fr);
    try { win = await documentPictureInPicture.requestWindow({ width: w, height: h }); }
    catch (e) { if (!quiet) toast("Não foi possível abrir a janela: " + e.message); console.warn("popup:", e); return false; }
  }
  adoptPopup(win, kind, fr);
  $("#stage-away").hidden = false;
  placeFrame();
  renderStageButtons();
  wakeControls();
  return true;
}
function adoptPopup(win, kind, fr) {
  const d = win.document;
  d.head.replaceChildren();
  d.body.replaceChildren();
  d.title = "Callz · " + (fr.querySelector("#stage-label")?.textContent || "live");
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
    const n = d.createElement("link");
    n.rel = "stylesheet";
    n.href = l.href;
    d.head.append(n);
  }
  d.body.className = "popup" + (kind === "window" ? " free" : "");
  popup.win = win;
  popup.kind = kind;
  popup.frame = fr;
  d.body.append(fr);
  stage.video?.play().catch(() => {});
  const back = () => { if (popup.win === win) returnFromPopup(); };
  win.addEventListener("pagehide", back, { once: true });
  // A plain window may close without pagehide reaching us.
  const t = setInterval(() => { if (win.closed) { clearInterval(t); back(); } }, 500);
  win.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (e.key === "Escape" && !d.fullscreenElement) closePopup();
    else if (k === "f" && kind === "window") { e.preventDefault(); toggleFullscreen(); }
  });
  d.addEventListener("fullscreenchange", () => {
    fr.classList.toggle("fill", !!d.fullscreenElement && false);
    renderStageButtons();
  });
}
// From the always-on-top window to a free one (asked inside it, so it is that
// window that opens the new one).
function popupToFree(max = false) {
  const old = popup.win, fr = popup.frame;
  if (!old || popup.kind !== "pip") return;
  const win = openFreeWindow(old, fr, max === true);
  if (!win) return toast("O navegador bloqueou a janela. Permita pop-ups para este site.");
  store.set("popupFree", true);
  popup.win = null; // the old window's pagehide must not bring the live back
  adoptPopup(win, "window", fr);
  old.close();
  renderStageButtons();
  renderAccount?.();
}
function closePopup() { popup.win?.close(); }
function returnFromPopup() {
  const fr = popup.frame;
  popup.win = popup.frame = popup.kind = null;
  stage.autoPip = false;
  if (fr) $("#stage").append(fr);
  $("#stage-away").hidden = true;
  stage.video?.play().catch(() => {});
  placeFrame();
  if (S.room) renderTiles();
  renderStageButtons();
}
// The desktop app asks "Pop-up / Minimizar" on close only while a live is on screen.
window.ocWatching = () => !!(S.watching && stage.video && !popup.win && !document.pictureInPictureElement);
// Minimizing the app (desktop) or leaving the tab (Chrome) keeps the live in a
// floating window. Called by the desktop app with a user gesture.
window.ocAutoPip = async (on) => {
  if (!on && popup.win) { if (stage.autoPip) closePopup(); return true; }
  if (on && CAN_POPUP && stage.video && !popup.win && !document.pictureInPictureElement && store.get("autoPip", true)) {
    if (await openPopup(true)) { stage.autoPip = true; return true; }
  }
  if (on) {
    if (!CAN_PIP || !stage.video || document.pictureInPictureElement || !store.get("autoPip", true)) return false;
    try { await stage.video.requestPictureInPicture(); stage.autoPip = true; return true; } catch { return false; }
  }
  if (stage.autoPip) exitPip();
  return true;
};
try {
  navigator.mediaSession?.setActionHandler?.("enterpictureinpicture", () => window.ocAutoPip(true));
} catch {}

$("#btn-unwatch").append(icon("eyeOff"));
$("#btn-pip-back").onclick = exitPip;
$("#btn-popup-back").onclick = closePopup;
$("#btn-popkind").onclick = () => popupToFree();
$("#btn-max").append(icon("winMax"));
$("#btn-max").onclick = toggleMaximize;
$("#btn-pip").onclick = togglePip;
$("#btn-full").onclick = toggleFullscreen;
$("#btn-focus").onclick = () => setFocus(!ui.focus);
$("#btn-fill").onclick = () => {
  const on = !$("#stage-frame").classList.contains("fill");
  $("#stage-frame").classList.toggle("fill", on);
  store.set("stageFill", on);
  renderStageButtons();
};
$("#stage-video").ondblclick = toggleFullscreen;
document.addEventListener("keydown", (e) => {
  if (!stage.video || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea, dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (k === "f") { e.preventDefault(); toggleFullscreen(); }
  else if (k === "p" && (CAN_PIP || CAN_POPUP)) { e.preventDefault(); togglePip(); }
  else if (k === "escape" && ui.focus && !document.fullscreenElement) setFocus(false);
});

// Small window: the live goes into the streamer's card instead of the stage.
new ResizeObserver(() => {
  const r = $("#call").getBoundingClientRect();
  if (!r.width) return;
  const compact = r.width < 560 || r.height < 430;
  if (compact === ui.compact) return;
  ui.compact = compact;
  $("#call").classList.toggle("compact", compact);
  if (S.room) renderTiles();
}).observe($("#call"));

function renderStageVol() {
  const off = S.stageMuted || S.stageVol === 0;
  $("#stage-mute").replaceChildren(icon(off ? "volOff" : "vol"));
  $("#stage-mute").title = off ? "Ativar som da transmissão" : "Silenciar transmissão";
  $("#stage-vol").value = S.stageMuted ? 0 : S.stageVol;
  $("#stage-vol").title = `Volume da transmissão: ${S.stageMuted ? 0 : S.stageVol}%`;
}
$("#btn-watch").onclick = () => setWatching(true);
$("#btn-unwatch").onclick = () => setWatching(false);
$("#stage-vol").oninput = (e) => {
  S.stageVol = Number(e.target.value);
  S.stageMuted = false;
  store.set("stageVol", S.stageVol); store.set("stageMuted", false);
  applyVolumes(); renderStageVol();
};
$("#stage-mute").onclick = () => {
  S.stageMuted = !(S.stageMuted || S.stageVol === 0);
  if (!S.stageMuted && S.stageVol === 0) S.stageVol = 50;
  store.set("stageMuted", S.stageMuted); store.set("stageVol", S.stageVol);
  applyVolumes(); renderStageVol();
};
renderStageVol();

// ---------- tiles ----------
function renderTiles() {
  const room = S.room;
  autoMembers();
  if (!room) { $("#stage").append($("#stage-frame")); $("#tiles").replaceChildren(); placeFrame(); return; }
  const all = [room.localParticipant, ...room.remoteParticipants.values()];
  const info = new Map((S.channels.find((c) => c.id === S.channel?.id)?.participants || []).map((p) => [p.identity, p]));
  const speaking = speakingNow();
  // Small window while watching: the streamer's card comes first and holds the live.
  const playerId = ui.compact && stage.video ? stage.who : null;
  if (playerId) all.sort((a, b) => (b.identity === playerId) - (a.identity === playerId));

  const nodes = all.map((p) => {
    const isMe = p === room.localParticipant;
    const extra = info.get(p.identity) || {};
    const streaming = isMe ? S.sharing : [...p.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShare);
    const micOff = isMe ? !(S.micOn && !S.deaf && !S.serverMuted && mic.track) : !micEnabled(p);
    const serverMuted = isMe ? S.serverMuted : extra.server_muted;
    const soPraMim = !isMe && !!S.localMuted[p.identity]; // "Silenciar só para mim"
    const isAdmin = isMe ? S.me.is_admin : extra.is_admin;
    const name = el("span", { class: "tname", title: p.name || p.identity }, (p.name || p.identity) + (isMe ? " (você)" : ""));
    const badges = el("span", { class: "badges" },
      isAdmin ? icon("crown", "crown") : null,
      stateIcon(isMe ? voiceState(p.identity) : { deaf: !!extra.deaf, muted: micOff, serverMuted: !!serverMuted }),
      !isMe && S.localMuted[p.identity] ? icon("volOff", "red") : null,
      (S.vols[p.identity] ?? 100) !== 100 && !isMe ? el("span", { class: "small" }, (S.vols[p.identity]) + "%") : null,
      streaming && !thumbs.has(p.identity) && (isMe || S.watching) ? el("span", { class: "live" }, "AO VIVO") : null,
    );
    const menu = isMe ? null : (e) => participantMenu(e.currentTarget, whoInCall(p, extra));
    const ctx = (e) => { e.preventDefault(); participantMenu(at(e), whoInCall(p, extra)); };

    if (p.identity === playerId) {
      // Reused between renders: the live inside it must never be taken out of the page.
      let card = $("#tiles").querySelector(".tile.player");
      if (!card || card.dataset.id !== p.identity) {
        card = el("div", { class: "tile player", "data-id": p.identity },
          el("div", { class: "player-slot" }), el("div", { class: "player-info" }));
      }
      card.classList.toggle("speaking", speaking.has(p.identity));
      card.classList.toggle("blocked", !!serverMuted);
      card.classList.toggle("localmute", soPraMim);
      card.onclick = menu;
      card.oncontextmenu = ctx;
      card.lastElementChild.replaceChildren(name, badges);
      return card;
    }
    return el("div", {
      class: "tile" + (speaking.has(p.identity) ? " speaking" : "") + (isMe ? " me" : "") + (serverMuted ? " blocked" : "") + (soPraMim ? " localmute" : ""),
      "data-id": p.identity,
      title: isMe ? "" : "Clique (ou botão direito) para volume" + (S.me.is_admin ? " e opções de admin" : ""),
      onclick: menu,
      oncontextmenu: ctx,
    },
      thumbs.has(p.identity) ? el("div", { class: "thumb", title: "Sua transmissão" },
        thumbs.get(p.identity), el("span", { class: "live" }, "AO VIVO"))
      : streaming && !isMe && !S.watching ? el("div", {
        class: "thumb idle", title: "Assistir a transmissão",
        onclick: (e) => { e.stopPropagation(); setWatching(true); },
      }, icon("screen"), el("span", {}, "Assistir"), el("span", { class: "live" }, "AO VIVO"))
      : avatar(p.name, p.identity),
      name, badges,
      serverMuted ? el("span", { class: "blocked-badge", title: "Silenciado por um admin para todos" }, icon("micOff")) : null,
      soPraMim ? el("span", { class: "localmute-badge", title: "Você silenciou esta pessoa só para você. Clique no card para voltar a ouvir." }, icon("volOff")) : null,
      soPraMim ? el("span", { class: "localmute-tag" }, "Mutado só para você") : null,
    );
  });
  // Never let the live leave the page with a card that is going away.
  const fr = $("#stage-frame"), keep = nodes.find((n) => n.classList.contains("player"));
  if (fr.closest("#tiles") && !(keep && keep.contains(fr))) $("#stage").append(fr);
  syncChildren($("#tiles"), nodes);
  placeFrame();
  renderControls();
  if (S.room) renderMembers();
}

// Like replaceChildren, but nodes already in place stay put (a playing video
// or a floating window inside them is not interrupted).
function syncChildren(parent, nodes) {
  nodes.forEach((n, i) => { if (parent.children[i] !== n) parent.insertBefore(n, parent.children[i] || null); });
  while (parent.children.length > nodes.length) parent.lastElementChild.remove();
}

// who: { identity, name, is_admin, server_muted, streaming, channelId }
function participantMenu(anchor, who) {
  const ident = who.identity;
  const isMe = ident === S.room?.localParticipant.identity || ident === "u" + S.me.id;
  const items = [{ head: who.name + (isMe ? " (você)" : "") }];

  if (!isMe) {
    const cur = S.vols[ident] ?? 100;
    // Até 200%: acima de 100% é um reforço para quem fala baixo (fica laranja).
    const texto = (v) => v > 100 ? `Volume: ${v}% (reforçado)` : `Volume: ${v}%`;
    const label = el("span", { class: cur > 100 ? "boosted" : "" }, texto(cur));
    const slider = el("input", { type: "range", min: 0, max: 200, step: 5, value: cur, class: "vol-boost",
      style: "--cem: 50%", title: "Arraste além do meio para reforçar uma voz baixa" });
    slider.oninput = () => {
      S.vols[ident] = Number(slider.value);
      label.textContent = texto(Number(slider.value));
      label.classList.toggle("boosted", Number(slider.value) > 100);
      applyVolumes();
    };
    slider.onchange = () => { store.set("vols", S.vols); renderTiles(); };
    items.push({ node: el("div", { class: "mslider" }, label, slider) });
    const lm = !!S.localMuted[ident];
    items.push({ label: lm ? "Voltar a ouvir" : "Silenciar só para mim", fn: () => {
      if (lm) delete S.localMuted[ident]; else S.localMuted[ident] = true;
      store.set("localMuted", S.localMuted);
      applyVolumes(); renderTiles();
    } });
    if (cur !== 100) items.push({ label: "Volume normal (100%)", fn: () => { delete S.vols[ident]; store.set("vols", S.vols); applyVolumes(); renderTiles(); } });
  }

  if (S.me?.is_admin && who.channelId) {
    const ch = who.channelId;
    items.push({ sep: true }, { head: "Admin" });
    items.push(who.server_muted
      ? { label: "Liberar microfone (para todos)", fn: () => mod("mute", { identity: ident, muted: false }, ch) }
      : { label: "Silenciar para todos", fn: () => mod("mute", { identity: ident, muted: true }, ch) });
    if (who.streaming) items.push({ label: "Encerrar live", red: true, fn: () => mod("stop-screen", undefined, ch) });
    if (!isMe) {
      items.push({ label: "Mover para outra sala…", fn: () => moveDialog(who) });
      items.push({ label: "Expulsar da sala", red: true, fn: async () => {
        if (await dialog({ title: "Expulsar da sala", text: `Remover ${who.name} da sala?`, ok: "Expulsar", danger: true }))
          mod("kick", { identity: ident }, ch);
      } });
    }
  }
  if (items.length === 1) return; // nothing to offer (yourself, not admin)
  popMenu(anchor, items);
}

function memberMenu(anchor, m) {
  if (!S.room || !S.room.remoteParticipants.has(m.identity)) return;
  const p = S.room.remoteParticipants.get(m.identity);
  const extra = (S.channels.find((c) => c.id === S.channel?.id)?.participants || []).find((x) => x.identity === m.identity) || {};
  participantMenu(anchor, whoInCall(p, extra));
}

// Everything the menu needs about someone in the call I'm in.
function whoInCall(p, extra) {
  return {
    identity: p.identity, name: p.name || p.identity, is_admin: extra.is_admin, server_muted: extra.server_muted,
    streaming: [...p.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShare),
    channelId: S.channel?.id,
  };
}

async function mod(action, body, channelId = S.channel?.id) {
  try {
    await api("POST", `/channels/${channelId}/${action}`, body);
    setTimeout(refreshState, 500);
  } catch (e) { toast(e.message); }
}

function moveDialog(p) {
  const from = p.channelId ?? S.channel?.id;
  const others = S.channels.filter((c) => c.id !== from);
  if (!others.length) return toast("Não há outra sala para mover.");
  const list = el("div", { class: "room-pick" }, others.map((c) =>
    el("button", { onclick: async (e) => {
      e.preventDefault();
      await mod("move", { identity: p.identity, to: c.id }, from);
      $("#dlg-cancel").click();
    } }, "🔊 " + c.name)));
  dialog({ title: `Mover ${p.name} para…`, body: list, noOk: true, cancel: "Fechar" });
}

// ---------- controls ----------
function setBtn(btn, iconName, label, state) {
  btn.replaceChildren(icon(iconName), el("span", { class: "lbl" }, label));
  if (btn.classList.contains("icon-only")) { btn.title = label; btn.setAttribute("aria-label", label); }
  btn.classList.toggle("off", state === "off");
  btn.classList.toggle("on", state === "on");
}

function renderControls() {
  const micLive = S.micOn && !S.deaf && !S.serverMuted;
  const bm = $("#btn-mic");
  bm.replaceChildren(icon(micLive ? "mic" : "micOff"));
  bm.classList.toggle("off", !micLive);
  bm.title = S.serverMuted
    ? (S.me?.is_admin ? "Silenciado por um admin · clique para liberar" : "Silenciado por um admin")
    : micLive ? (PTT.on() ? `Desligar microfone (apertar para falar: ${PTT.get().label})` : "Desligar microfone") : "Ligar microfone";
  bm.disabled = S.serverMuted && !S.me?.is_admin;
  const bd = $("#btn-deaf");
  bd.replaceChildren(icon(S.deaf ? "headOff" : "head"));
  bd.classList.toggle("off", S.deaf);
  bd.title = S.deaf ? "Ligar o som da sala" : "Silenciar a sala (a live tem o próprio volume)";

  setBtn($("#c-mic"), micLive ? "mic" : "micOff", micLive ? "Microfone" : "Mudo", micLive ? "" : "off");
  $("#c-mic").title = bm.title;
  $("#c-mic").disabled = bm.disabled;
  setBtn($("#c-deaf"), S.deaf ? "headOff" : "head", S.deaf ? "Som desligado" : "Som", S.deaf ? "off" : "");
  $("#c-deaf").title = bd.title;
  const afk = !!S.channel?.afk;
  setBtn($("#c-screen"), S.sharing ? "screenOff" : "screen", S.sharing ? "Parar transmissão" : "Transmitir tela", S.sharing ? "on" : "");
  $("#c-screen").hidden = !CAN_SHARE || afk; // phones: voice and watching only
  // One live per room: while someone else is on, the button waits.
  const myId = S.room?.localParticipant.identity;
  const liveBy = S.sharing || !S.room ? null : [...S.room.remoteParticipants.values()].find((p) =>
    [...p.trackPublications.values()].some((t) => t.source === Track.Source.ScreenShare))
    || S.channels.find((c) => c.id === S.channel?.id)?.participants.find((p) => p.streaming && p.identity !== myId);
  $("#c-screen").disabled = !!liveBy;
  $("#c-screen").classList.toggle("busy", !!liveBy);
  $("#c-screen").title = liveBy ? `${liveBy.name || liveBy.identity} já está ao vivo. Só uma pessoa transmite por vez.` : S.sharing ? "Parar transmissão" : "Transmitir tela";
  setBtn($("#c-unwatch"), "eyeOff", "Parar de assistir");
  $("#c-unwatch").title = "Parar de assistir a live";
  $("#c-unwatch").hidden = !(S.watching && stage.video);
  setBtn($("#c-settings"), "gear", "Configurações");
  $("#c-settings").classList.add("icon-only");
  $("#c-settings").title = "Configurações";
  const offline = !S.channel;
  for (const id of ["#c-mic", "#c-deaf"]) $(id).hidden = offline;
  // O ícone da bandeja (ao lado do relógio) acompanha mic, som e live.
  window.OpenCallDesktop?.trayState?.({ inCall: !offline, mic: micLive, deaf: !!S.deaf, live: !!S.sharing });
  if (offline) $("#c-screen").hidden = true;
  // In the Lobby the way out is leaving Callz itself: quit the app, or sign out on the site.
  const outLabel = window.OpenCallDesktop?.quit ? "Sair do aplicativo" : "Sair";
  setBtn($("#c-leave"), offline ? "head" : afk ? "power" : "door", offline ? "Conectar" : afk ? outLabel : "Voltar ao Lobby");
  $("#c-leave").classList.toggle("join", offline);
  $("#c-leave").title = offline ? "Entrar no Lobby (mutado) para voltar a falar" : afk ? (window.OpenCallDesktop?.quit ? "Fechar o Callz" : "Sair da sua conta") : "Sair da sala (vai para o " + (S.channels.find((c) => c.afk)?.name || "Lobby") + ", mutado)";

  const st = $("#me-status");
  st.textContent = afk ? "No Lobby (mutado)" : S.serverMuted ? "Silenciado por admin"
    : S.channel && PTT.on() && S.micOn && !S.deaf ? "Segure " + PTT.get().label + " para falar"
    : S.channel ? "Na sala " + S.channel.name : "Online";
  st.classList.toggle("on", !!S.room && !S.serverMuted);
  st.classList.toggle("red", S.serverMuted && !afk);
}

$("#btn-mic").onclick = $("#c-mic").onclick = toggleMic;
$("#btn-deaf").onclick = $("#c-deaf").onclick = toggleDeaf;
$("#c-screen").onclick = () => (S.sharing ? stopShare() : startShare());
// Leaving a call parks you in the away room; from there it disconnects.
$("#c-leave").onclick = () => {
  const afk = S.channels.find((c) => c.afk);
  if (!S.channel) return afk && joinChannel(afk, { quiet: true }); // disconnected: "Conectar"
  if (S.channel?.afk) {
    if (window.OpenCallDesktop?.quit) return window.OpenCallDesktop.quit();
    return dialog({ title: "Sair do Callz?", body: "Você sai da sua conta neste aparelho. Para voltar, é só entrar de novo.", ok: "Sair", danger: true,
      onOk: async () => { await api("POST", "/logout").catch(() => {}); hardLogout(); } });
  }
  if (!afk) return leaveRoom();
  joinChannel(afk);
};
$("#c-unwatch").onclick = () => setWatching(false);
// Admin ends someone's live only through a right-click on the picture, never by a stray click.
$("#stage-frame").addEventListener("contextmenu", (e) => {
  if (!S.me?.is_admin || !stage.video) return;
  e.preventDefault();
  popMenu(at(e), [{ label: "Encerrar live", red: true, fn: () => mod("stop-screen") }]);
});
$("#btn-new-room").replaceChildren(icon("plus"), el("span", {}, "Criar sala"));
// Build your own: pick the background, then any color (or your own with the picker).
function themePicker() {
  const box = el("div", { class: "theme-pick" });
  const draw = () => {
    const cur = Theme.get();
    const bases = el("div", { class: "tp-bases" }, Object.entries(Theme.BASES).map(([k, name]) =>
      el("button", { class: "tp-base tp-" + k + (cur.base === k ? " on" : ""), onclick: () => { Theme.set({ base: k }); draw(); } },
        el("span", { class: "tp-prev" }, el("i")), name)));
    const known = Object.values(Theme.COLORS);
    const sw = Object.entries(Theme.COLORS).map(([k, c]) => {
      const b = el("button", { class: "tp-sw" + (cur.accent === c ? " on" : ""), title: k[0].toUpperCase() + k.slice(1), "aria-label": k, onclick: () => { Theme.set({ accent: c }); draw(); } });
      b.style.background = c;
      return b;
    });
    const custom = el("input", { type: "color", value: cur.accent, title: "Escolher qualquer cor", "aria-label": "Escolher qualquer cor" });
    custom.oninput = () => Theme.set({ accent: custom.value });
    custom.onchange = () => draw();
    const own = el("label", { class: "tp-sw tp-own" + (known.includes(cur.accent) ? "" : " on"), title: "Escolher qualquer cor" }, custom, icon("plus"));
    if (!known.includes(cur.accent)) own.style.background = cur.accent;
    box.replaceChildren(el("div", { class: "mhead" }, "Fundo"), bases, el("div", { class: "mhead" }, "Cor"), el("div", { class: "tp-colors" }, sw, own));
  };
  draw();
  return box;
}
$("#btn-menu").append(icon("gear"));
$("#btn-menu").onclick = () => openSettings();
$("#c-settings").onclick = () => openSettings("audio");

function changePassword() {
  dialog({
    title: "Trocar minha senha",
    input: { type: "password", placeholder: "Senha atual", autocomplete: "current-password" },
    input2: { type: "password", placeholder: "Nova senha (mínimo 8)", autocomplete: "new-password" },
    ok: "Trocar",
    onOk: async ([current, next]) => {
      const r = await api("POST", "/me/password", { current, new: next });
      S.token = r.token;
      localStorage.setItem("opencall_token", S.token);
      toast("Senha alterada.");
    },
  });
}

// ---------- panels ----------
$("#btn-sidebar").append(icon("menu"));
// Phones: the rooms slide in over the call; tapping the dimmed area closes them.
function setSidebarOpen(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#scrim").hidden = !open;
}
$("#btn-sidebar").onclick = () => setSidebarOpen(!$("#sidebar").classList.contains("open"));
$("#scrim").onclick = () => setSidebarOpen(false);
function closeSidebar() { setSidebarOpen(false); }
$("#btn-members").append(icon("users"));
$("#btn-rooms").append(icon("sidebar"));
// The centered name must never sit on top of the room title or its pills.
function fitBrand() {
  const bar = document.querySelector(".topbar"), brand = bar.querySelector(".top-brand");
  bar.classList.remove("tight");
  if (getComputedStyle(brand).display === "none") return;
  const left = [...bar.querySelectorAll("#call-title, #call-conn, #call-count")].filter((e) => !e.hidden && e.offsetWidth);
  const end = Math.max(0, ...left.map((e) => e.getBoundingClientRect().right));
  if (end + 12 > brand.getBoundingClientRect().left) bar.classList.add("tight");
}
new ResizeObserver(fitBrand).observe(document.querySelector(".topbar"));
new MutationObserver(fitBrand).observe(document.querySelector(".topbar"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
function setRoomsVisible(v) {
  $("#app-view").classList.toggle("no-rooms", !v);
  $("#btn-rooms").classList.toggle("active", !v);
  $("#btn-rooms").title = v ? "Esconder as salas" : "Mostrar as salas";
}
$("#btn-rooms").onclick = () => {
  const v = $("#app-view").classList.contains("no-rooms");
  setRoomsVisible(v);
  if (!ui.focus) store.set("rooms", v);
};
function setMembersVisible(v) {
  $("#app-view").classList.toggle("no-members", !v);
  $("#btn-members").classList.toggle("active", v);
}
// Narrow windows show the members list over the call: closed until asked for.
const NARROW = matchMedia("(max-width: 1100px)");
$("#btn-members").onclick = (e) => {
  e.stopPropagation();
  const v = $("#app-view").classList.contains("no-members");
  setMembersVisible(v);
  if (!NARROW.matches && !ui.focus) store.set("members", v);
};
NARROW.addEventListener("change", () => setMembersVisible(!ui.focus && !NARROW.matches && store.get("members", true)));
document.addEventListener("pointerdown", (e) => {
  if (NARROW.matches && !$("#app-view").classList.contains("no-members") && !e.target.closest("#members, #btn-members, #menu, dialog")) setMembersVisible(false);
});

// ---------- session ----------
async function hardLogout() {
  if (S.room) await leaveRoom({ quiet: true });
  S.token = null;
  S.me = null;
  localStorage.removeItem("opencall_token");
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
}

async function startApp() {
  // The IA forte model (10 MB compressed) is fetched now, so entering a call doesn't wait for it.
  if (AudioPrefs.get().suppression === "dfn" && DFN_OK) loadDfn().catch(() => {});
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#me-name").textContent = S.me.display_name;
  $("#me-avatar").replaceWith(Object.assign(avatar(S.me.display_name, "u" + S.me.id), { id: "me-avatar" }));
  setMembersVisible(!NARROW.matches && store.get("members", true));
  setRoomsVisible(store.get("rooms", true));
  renderControls();
  await refreshState();
  // Back from "Atualizar agora": return to the same room (and the live).
  const back = sessionStorage.getItem("opencall_rejoin");
  if (back) {
    sessionStorage.removeItem("opencall_rejoin");
    const { id, watching } = JSON.parse(back);
    const c = S.channels.find((x) => x.id === id);
    if (c) { S.autoWatch = !!watching; joinChannel(c); }
  } else {
    // Whoever opens Callz shows up in the away room.
    const afk = S.channels.find((x) => x.afk);
    if (afk && !S.channel) joinChannel(afk, { quiet: true });
    // First time here: offer the guided mic setup.
    if (!store.get("micSetup")) setTimeout(() => { if (!$("#dlg-mic").open) micWizard.open(); }, 900);
  }
  checkUpdates();
}

$("#login-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  $("#login-error").textContent = "";
  try {
    const password = f.password.value;
    const r = await api("POST", "/login", { username: f.username.value.trim(), password });
    S.token = r.token;
    S.me = r.user;
    localStorage.setItem("opencall_token", S.token);
    f.reset();
    if (S.me.must_change_password) return askNewPassword(password);
    await startApp();
  } catch (e) {
    $("#login-error").textContent = e.message;
  }
});

// ---------- access request ----------
function showLoginCard(id) {
  for (const c of ["#login-form", "#req-form", "#req-done", "#pw-form"]) $(c).hidden = c !== id;
  $(id).querySelector("input")?.focus();
}
// Asked once when the page loads, so the click opens its window right away.
const forgotOpt = fetch("api/password/options").then((r) => r.json()).catch(() => null);
$("#go-forgot").onclick = async (e) => {
  e.preventDefault();
  // Never wait long: unknown (slow or failed) counts as "e-mail is on"; the server says if it isn't.
  const opt = (await Promise.race([forgotOpt, new Promise((r) => setTimeout(r, 800))])) || { email_reset: true };
  if (!opt.email_reset) {
    return dialog({ title: "Esqueceu a senha?", noOk: true, cancel: "Entendi",
      body: el("p", {}, "Chame um administrador do Callz e peça para resetar sua senha. No próximo login você escolhe uma senha nova.") });
  }
  const typed = $("#login-form [name=username]").value.trim();
  dialog({
    title: "Esqueceu a senha?",
    body: [el("p", {}, "Digite seu usuário ou o e-mail da sua conta. Mandamos um link para você escolher uma senha nova."),
      el("p", { class: "small" }, "Não tem e-mail cadastrado? Chame um administrador.")],
    input: { placeholder: "Usuário ou e-mail", value: typed, max: 254, autocomplete: "username" },
    ok: "Enviar link",
    onOk: async ([login]) => {
      if (!login.trim()) throw new Error("Digite seu usuário ou e-mail.");
      const r = await api("POST", "/password/forgot", { login: login.trim() });
      setTimeout(() => dialog({ title: "Confira seu e-mail", noOk: true, cancel: "Ok", body: el("p", {}, r.message) }), 50);
    },
  });
};
$("#go-request").onclick = (e) => { e.preventDefault(); $("#req-error").textContent = ""; showLoginCard("#req-form"); };
document.querySelectorAll(".go-login").forEach((b) => b.onclick = (e) => { e.preventDefault(); showLoginCard("#login-form"); });
$("#req-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  $("#req-error").textContent = "";
  if (f.password.value !== f.confirm.value) { $("#req-error").textContent = "As senhas não são iguais."; return; }
  try {
    await api("POST", "/register", { display_name: f.display_name.value.trim(), username: f.username.value.trim(), password: f.password.value });
    $("#login-form").username.value = f.username.value.trim().toLowerCase();
    f.reset();
    showLoginCard("#req-done");
  } catch (e) {
    $("#req-error").textContent = e.message;
  }
});

// First access or password reset by an admin: the server blocks everything until this is done.
function askNewPassword(current) {
  $("#login-form").hidden = true;
  const f = $("#pw-form");
  f.hidden = false;
  f.new.focus();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    $("#pw-error").textContent = "";
    if (f.new.value !== f.confirm.value) { $("#pw-error").textContent = "As senhas não são iguais."; return; }
    try {
      const r = await api("POST", "/me/password", { current, new: f.new.value });
      S.token = r.token;
      localStorage.setItem("opencall_token", S.token);
      S.me = await api("GET", "/me");
      f.reset();
      f.hidden = true;
      $("#login-form").hidden = false;
      toast("Senha definida. Bem-vindo!");
      await startApp();
    } catch (e) {
      $("#pw-error").textContent = e.message;
    }
  };
}

document.addEventListener("visibilitychange", () => { if (!document.hidden && S.me) refreshState(); });

// Polling doubles as the "I'm online" signal: frequent while visible, rare in the background.
(function poll() {
  setTimeout(async () => { if (S.me) await refreshState(); poll(); }, document.hidden ? 15000 : 4000);
})();
setInterval(async () => {
  if (!S.me) return;
  try { S.me = await api("GET", "/me"); renderControls(); } catch {}
}, 60000);

window.addEventListener("beforeunload", () => {
  if (S.sharing && S.channel) {
    fetch(`api/channels/${S.channel.id}/screen/release`, { method: "POST", keepalive: true, headers: { Authorization: "Bearer " + S.token } });
  }
});

// ---------- updates ----------
// The page knows the version it was loaded with; the server reports the one it
// runs. When they differ the page reloads by itself, but never in the middle of
// a call: then a bar offers to update now, and it happens when the call ends.
// The desktop app updates its own program the same way (see desktop/src/main.js);
// the Android app downloads the new APK and asks the system to install it.
const WEB_VERSION = document.querySelector('meta[name="oc-version"]')?.content || "";
const upd = { webPending: false, apps: {}, checked: 0, desktop: null, android: null, askedApk: 0 };
const DESKTOP = window.OpenCallDesktop || null;
const DESKTOP_UA = navigator.userAgent.match(/OpenCallDesktop\/([\d.]+)/)?.[1];
const ANDROID_APP = !!window.Capacitor?.isNativePlatform?.();
const newer = (a, b) => { // is version a newer than b? ("1.10.0" vs "1.9.2")
  const x = String(a || "").split(".").map(Number), y = String(b || "").split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
};

async function checkUpdates(manual = false) {
  if (manual) { upd.busy = true; $("#upd-check").disabled = true; $("#upd-check").textContent = "Verificando…"; }
  try {
    const r = await fetch("api/version", { cache: "no-store" });
    const v = await r.json();
    upd.apps = v.apps || {};
    upd.checked = Date.now();
    if (WEB_VERSION && !WEB_VERSION.startsWith("__") && v.web && v.web !== WEB_VERSION) {
      upd.webPending = true;
      if (!S.room) reloadIfIdle();
    }
    if (DESKTOP && manual) DESKTOP.checkForUpdates?.();
    if (ANDROID_APP) await androidUpdateCheck(manual);
  } catch {}
  if (manual) { upd.busy = false; $("#upd-check").disabled = false; }
  renderUpdates();
}

// Reload unless the person is typing something or has a window open.
function reloadIfIdle() {
  if (S.room && !S.channel?.afk) return renderUpdates(); // the away room is not a call: reload and come back
  if (S.channel) sessionStorage.setItem("opencall_rejoin", JSON.stringify({ id: S.channel.id, watching: false }));
  const busy = document.querySelector("dialog[open]") || [...document.querySelectorAll("#login-view input")].some((i) => i.value) || drag.who;
  if (busy) return setTimeout(reloadIfIdle, 20000);
  location.reload();
}
function updateNow() {
  if (S.channel) sessionStorage.setItem("opencall_rejoin", JSON.stringify({ id: S.channel.id, watching: S.watching }));
  location.reload();
}
$("#btn-update-now").onclick = updateNow;

async function androidUpdateCheck(manual) {
  const P = window.Capacitor?.Plugins?.OpenCall;
  if (!upd.android) {
    try { upd.android = await P.appInfo(); } catch { upd.android = { code: 1, name: (navigator.userAgent.match(/OpenCallAndroid\/([\d.]+)/) || [])[1] || "1.0", old: true }; }
  }
  const latest = upd.apps.android;
  if (!latest || !(latest.code > upd.android.code)) return;
  // Installs by itself, never during a call (it would end the call): the app
  // closes for a few seconds and reopens on the new version.
  if (manual || S.room || upd.askedApk === latest.code) return;
  upd.askedApk = latest.code;
  if (P?.canInstall) {
    const c = await P.canInstall().catch(() => ({}));
    if (c.allowed) {
      toast("Atualizando o app para a versão " + latest.name + ". Ele fecha e reabre sozinho em instantes.", 9000);
      return installApk();
    }
    // One time only: Android must allow OpenCall to install apps.
    const ok = await dialog({ title: "Atualizações automáticas", body: "Para o Callz se atualizar sozinho, permita uma única vez que ele instale apps. Na próxima tela, ligue \"Permitir desta fonte\" e volte para o app.", ok: "Permitir", cancel: "Agora não" });
    if (ok) { upd.needPerm = true; installApk(); }
    return;
  }
  // Version 1.1 of the app: Android asks for confirmation.
  const ok = await dialog({ title: "Nova versão do app", body: `A versão ${latest.name} do Callz para Android está pronta. Instalar agora? Leva menos de um minuto.`, ok: "Atualizar", cancel: "Depois" });
  if (ok) installApk();
}
// Back from Android's settings after allowing it: try the update again.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && upd.needPerm) { upd.needPerm = false; upd.askedApk = 0; setTimeout(checkUpdates, 800); }
});
async function installApk() {
  const P = window.Capacitor?.Plugins?.OpenCall;
  if (!P?.installUpdate) return toast("Esta versão do app não se atualiza sozinha: baixe a nova em automationz.ddns.net/opencall pelo navegador do celular e instale por cima.", 9000);
  upd.android.state = "downloading";
  renderUpdates();
  try {
    await P.installUpdate({ url: location.origin + "/downloads/" + (upd.apps.android.file || "OpenCall.apk") });
    upd.android.state = "installing";
  } catch (e) {
    upd.android.state = "";
    const msg = e.message || String(e);
    toast(/Permita/.test(msg) ? msg : "Não foi possível baixar a atualização: " + msg, 6000);
  }
  renderUpdates();
}

DESKTOP?.onUpdate?.((st) => { upd.desktop = st; renderUpdates(); });

// One version number, one status line, one button: "Verificar" or, when something new is there, "Atualizar".
function renderUpdates() {
  $("#update-bar").hidden = !(upd.webPending && S.room && !S.channel?.afk);
  let name = "Callz no navegador", ver = WEB_VERSION.slice(0, 7) || "dev", status = "ok", msg = "Você está atualizado", action = null, appNews = false;
  const prog = $("#upd-progress");
  prog.hidden = true;
  if (DESKTOP || DESKTOP_UA) {
    name = "Callz para computador";
    ver = DESKTOP?.version || DESKTOP_UA || ver;
    const latest = upd.apps.desktop?.version, st = upd.desktop || {};
    if (!DESKTOP) {
      if (latest && newer(latest, ver)) { appNews = true; status = "new"; msg = `A versão ${latest} chegou: instale por cima uma vez.`; action = ["Baixar", () => window.open(new URL("baixar.html", location.href).href, "_blank")]; }
    } else if (st.state === "downloading") {
      appNews = true; status = "new"; msg = `Baixando a versão ${st.version || latest || ""}…`;
      prog.hidden = false; prog.firstElementChild.style.width = (st.percent || 0) + "%";
    } else if (st.state === "ready") {
      appNews = true; status = "new"; msg = `Versão ${st.version} pronta para instalar.`; action = ["Atualizar", () => DESKTOP.installUpdate()];
    } else if (st.state === "error") {
      status = "err"; msg = "Não consegui verificar agora.";
    } else if (st.state === "checking") {
      status = "busy"; msg = "Verificando…";
    }
  } else if (ANDROID_APP) {
    name = "Callz para Android";
    const a = upd.android || {}, latest = upd.apps.android;
    ver = a.name || "?";
    appNews = !!(latest && a.code && latest.code > a.code);
    if (a.state === "downloading") { status = "new"; msg = `Baixando a versão ${latest?.name}…`; }
    else if (a.state === "installing") { status = "new"; msg = "Instalando… o app fecha e reabre sozinho."; }
    else if (appNews) { status = "new"; msg = `A versão ${latest.name} está disponível.`; action = ["Atualizar", installApk]; }
  }
  if (!action && upd.webPending) { status = "new"; msg = "Nova versão pronta."; action = ["Atualizar", updateNow]; }
  $("#upd-name").textContent = name;
  $("#upd-ver").textContent = (/^\d/.test(ver) ? "v" : "") + ver;
  $("#upd-status").className = "upd-status " + status;
  $("#upd-status").replaceChildren(status === "ok" ? icon("check") : "", el("span", {}, msg));
  const b = $("#upd-check");
  if (!upd.busy) {
    b.textContent = action ? action[0] : "Verificar atualizações";
    b.onclick = action ? action[1] : () => checkUpdates(true);
  }
  $("#upd-dot").hidden = !(upd.webPending || appNews);
  $("#upd-checked").textContent = upd.checked ? "Última verificação: " + new Date(upd.checked).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
}
setInterval(() => checkUpdates(), 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - upd.checked > 20000) checkUpdates(); });

(async () => {
  if (!LK) { document.body.textContent = "Falha ao carregar o Callz (biblioteca de áudio ausente)."; return; }
  if (!S.token) { $("#login-view").hidden = false; checkUpdates(); return; }
  try {
    S.me = await api("GET", "/me");
    // The temporary password is needed to set a new one, so log in again.
    if (S.me.must_change_password) return hardLogout();
    await startApp();
  } catch {
    hardLogout();
  }
})();

// In a browser (where the app exists): suggest the app, once per device.
(() => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (IN_APP || ios || store.get("appTip")) return;
  const tip = $("#app-tip");
  const done = () => { store.set("appTip", 1); tip.hidden = true; };
  setTimeout(() => { document.body.append(tip); tip.hidden = false; }, 4000);
  $("#app-tip-ok").onclick = done;
  $("#app-tip-get").onclick = done;
})();

// iPhone/iPad in Safari: the bars only go away when opened from a Home Screen icon. Say how, once.
(() => {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (!ios || standalone || store.get("iosTip")) return;
  const tip = $("#ios-tip");
  document.body.append(tip);
  tip.hidden = false;
  $("#ios-tip-ok").onclick = () => { store.set("iosTip", 1); tip.hidden = true; };
})();
