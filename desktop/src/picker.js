"use strict";
const $ = (s) => document.querySelector(s);
let data = { sources: [], audio: false, games: [] };
let kind = "screen";
let selected = null;

function el(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(k);
  return e;
}
function img(src) {
  const i = document.createElement("img");
  i.src = src;
  i.alt = "";
  return i;
}

// A fullscreen game that isn't in the window list gets a card explaining why,
// with a shortcut to the whole screen (which does capture it).
function gameCards(list) {
  if (kind !== "window") return [];
  const screen = data.sources.find((s) => s.screen);
  return (data.games || []).filter((g) => !list.some((s) => s.name.toLowerCase().includes(g.toLowerCase()))).map((g) => {
    const b = el("button", "src game",
      el("div", "img", el("div", "gtxt", document.createTextNode("Tela cheia exclusiva"))),
      el("div", "name", document.createTextNode(g)));
    b.title = g + " está em tela cheia exclusiva: transmita a Tela inteira";
    const info = el("p", "gnote", document.createTextNode(
      "Em tela cheia exclusiva o Windows não deixa transmitir só a janela do jogo. Clique para transmitir a Tela inteira " +
      "(o jogo aparece normalmente). Para o mouse não sumir no menu e o jogo aparecer aqui, coloque o jogo em \"Tela cheia em janela\"."));
    b.append(info);
    b.onclick = () => { if (!screen) return; selected = screen.id; $("#ok").disabled = false; switchTo("screen"); };
    return b;
  });
}

function switchTo(k) {
  kind = k;
  document.querySelectorAll(".tabs button").forEach((x) => x.classList.toggle("on", x.dataset.k === k));
  render();
}

function render() {
  const list = data.sources.filter((s) => (kind === "screen") === s.screen);
  $("#tip").hidden = kind !== "window";
  const extra = gameCards(list);
  $("#list").replaceChildren(...extra, ...(list.length ? list.map((s) => {
    const b = el("button", "src" + (selected === s.id ? " sel" : ""),
      el("div", "img", s.thumb ? img(s.thumb) : null),
      el("div", "name", s.icon ? img(s.icon) : null, document.createTextNode(s.name)));
    b.title = s.name;
    b.onclick = () => { selected = s.id; $("#ok").disabled = false; render(); };
    b.ondblclick = () => { selected = s.id; ok(); };
    return b;
  }) : extra.length ? [] : [el("div", "empty", document.createTextNode(kind === "screen" ? "Nenhuma tela encontrada." : "Nenhuma janela aberta."))]));
}

function ok() {
  if (!selected) return;
  window.picker.choose({ id: selected, audio: data.audio && $("#audio").checked });
}

document.querySelectorAll(".tabs button").forEach((b) => b.onclick = () => switchTo(b.dataset.k));
$("#cancel").onclick = () => window.picker.choose(null);
$("#ok").onclick = ok;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") window.picker.choose(null);
  if (e.key === "Enter") ok();
});

window.picker.sources().then((d) => {
  data = d;
  $("#audio-row").hidden = !d.audio;
  $("#spacer").hidden = d.audio;
  const screens = d.sources.filter((s) => s.screen);
  if (screens.length === 1) { selected = screens[0].id; $("#ok").disabled = false; }
  // A game already open opens the picker on its card.
  if ((d.games || []).length) switchTo("window"); else render();
  setInterval(async () => {
    const fresh = await window.picker.refresh().catch(() => null);
    if (!fresh) return;
    data = { ...fresh, audio: data.audio };
    if (selected && !data.sources.some((s) => s.id === selected)) { selected = null; $("#ok").disabled = true; }
    render();
  }, 3000);
});
