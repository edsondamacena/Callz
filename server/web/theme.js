"use strict";
// Color theme, saved on this device: a background (Escuro, Preto, Branco) plus any accent color.
// Loaded in <head> so pages never flash in the wrong colors; the login, the download page,
// the backgrounds and the logo all follow it.
(() => {
  const KEY = "opencall_theme";
  const BASES = {
    escuro: "Escuro", preto: "Preto", grafite: "Grafite", marinho: "Marinho",
    aurora: "Aurora", branco: "Branco", cinza: "Cinza claro", creme: "Creme",
  };
  const LIGHT = { branco: 1, cinza: 1, creme: 1 };
  const COLORS = {
    azul: "#2b8cff", ciano: "#06b6d4", oceano: "#14b8a6", verde: "#22c55e", amarelo: "#eab308",
    laranja: "#f97316", vermelho: "#ef4444", rosa: "#ec4899", roxo: "#8b5cf6", grafite: "#9ca3af",
  };
  // Older saves were one word.
  const OLD = { azul: ["escuro", "#2b8cff"], black: ["preto", "#e5e7eb"], branco: ["branco", "#2563eb"] };
  const DEFAULT = { base: "escuro", accent: "#2b8cff" };

  const hex = (h) => /^#[0-9a-f]{6}$/i.test(h || "") ? h.toLowerCase() : null;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  function hsl(h) {
    const [r, g, b] = rgb(h), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(hue * 60 + 360) % 360, s, l];
  }
  const lum = (h) => { const c = rgb(h).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };

  function read() {
    let t;
    try { t = JSON.parse(localStorage.getItem(KEY)); } catch {}
    if (typeof t === "string") t = OLD[t] ? { base: OLD[t][0], accent: OLD[t][1] } : COLORS[t] ? { base: "escuro", accent: COLORS[t] } : null;
    if (!t || !BASES[t.base] || !hex(t.accent)) t = DEFAULT;
    return { base: t.base, accent: hex(t.accent) };
  }
  function apply(t) {
    const root = document.documentElement, a = t.accent, [h, s] = hsl(a);
    const light = !!LIGHT[t.base];
    root.dataset.theme = t.base;
    root.dataset.mode = light ? "light" : "dark";
    root.style.setProperty("--accent", a);
    root.style.setProperty("--accent-h", `color-mix(in srgb, ${a} 82%, ${light ? "#000" : "#fff"})`);
    root.style.setProperty("--neon", light ? `color-mix(in srgb, ${a} 85%, #000)` : `color-mix(in srgb, ${a} 70%, #fff)`);
    root.style.setProperty("--on-accent", lum(a) > 0.45 ? "#0b0f17" : "#ffffff");
    // The logo is drawn in blue (hue ~214): turn it to the chosen color, or grey for grey/white picks.
    root.style.setProperty("--logo-filter", s < 0.18 ? "grayscale(1) brightness(1.3)" : `hue-rotate(${Math.round(h - 214)}deg)`);
  }
  function set(t) {
    const cur = read();
    const next = { base: BASES[t.base] ? t.base : cur.base, accent: hex(t.accent) || cur.accent };
    localStorage.setItem(KEY, JSON.stringify(next));
    apply(next);
    return next;
  }
  apply(read());
  window.OpenCallTheme = { BASES, LIGHT, COLORS, get: read, set };
})();
