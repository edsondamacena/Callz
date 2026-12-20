import { chromium } from "playwright";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const b = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--use-file-for-fake-audio-capture=/t/mix2.wav", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await b.newContext({ permissions: ["microphone"] });
await ctx.addInitScript(() => localStorage.setItem("opencall_micSetup", JSON.stringify("ok")));
const p = await ctx.newPage();
p.on("console", (m) => { const t = m.text(); if (m.type() === "error" || /DeepFilterNet|RNNoise|worklet/i.test(t)) errors.push(m.type() + ": " + t.slice(0, 300)); });
p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
await p.goto("http://127.0.0.1:8088/");
const login = await p.evaluate(async () => {
  let tok = "";
  const j = (m, u, b) => fetch(u, { method: m, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(b) }).then(async (r) => [r.status, await r.text()]);
  const a = await j("POST", "/api/login", { username: "teste", password: "Senha-Inicial-123" });
  tok = JSON.parse(a[1]).token;
  const c = await j("POST", "/api/me/password", { current: "Senha-Inicial-123", new: "Senha-Nova-456!" });
  try { const t2 = JSON.parse(c[1]).token; if (t2) tok = t2; } catch {}
  localStorage.setItem("opencall_token", tok);
  return [a[0], c[0], c[1].slice(0, 80)];
});
console.log("login/troca de senha:", JSON.stringify(login));
await p.reload();
await sleep(2500);
await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
await p.click("#c-settings");
await sleep(500);
await p.click('#dlg-settings [data-tab="audio"]').catch(() => {});
await sleep(1500);
const ui = await p.evaluate(() => ({
  dfnOpcao: !document.querySelector("#a-dfn-opt").hidden,
  temRadioDfn: !!document.querySelector('input[name="suppression"][value="dfn"]'),
  gateAuto: !!document.querySelector('input[name="gateAuto"]'),
}));
console.log("tela:", JSON.stringify(ui));

async function modo(supp, gate) {
  await p.evaluate(([supp, gate]) => {
    const f = document.querySelector("#audio-form");
    f.querySelector(`input[name="suppression"][value="${supp}"]`).click();
    if (f.gate.checked !== gate) f.gate.click();
    if (gate && !f.gateAuto.checked) f.gateAuto.click();
  }, [supp, gate]);
  await sleep(4000);
  // Sample the processed output (what would be sent) for 20 s: level per 100 ms.
  return p.evaluate(async () => {
    const pipe = eval('audioDlg').temp || eval('mic').pipeline;
    const ac = new AudioContext();
    const src = ac.createMediaStreamSource(pipe.outputStream());
    const an = ac.createAnalyser(); an.fftSize = 2048; src.connect(an);
    const buf = new Float32Array(2048), lv = [];
    const t0 = performance.now();
    while (performance.now() - t0 < 20000) {
      an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
      lv.push(10 * Math.log10(s / buf.length + 1e-12));
      await new Promise((r) => setTimeout(r, 100));
    }
    ac.close();
    lv.sort((a, b) => a - b);
    const pct = (k) => +lv[Math.floor(lv.length * k)].toFixed(1);
    return { p10: pct(0.1), p50: pct(0.5), p90: pct(0.9), dfn: !!pipe.dfn, dfnInfo: pipe.dfnInfo || null, gate: pipe.gateInfo || null, dfnFalhou: !!pipe.dfnFailed };
  });
}
for (const [s, g] of [["browser", false], ["rnnoise", false], ["dfn", false], ["dfn", true], ["browser", true]]) {
  const r = await modo(s, g);
  console.log(`modo ${s}${g ? " + gate auto" : ""}:`, JSON.stringify(r));
}
// "Ouvir meu microfone" opens its own mic and stops cleanly.
await p.click("#a-test"); await sleep(1500);
const ouvir = await p.evaluate(() => ({ botao: document.querySelector("#a-test").textContent, tocando: !!eval('audioDlg').monitor && !eval('audioDlg').monitor.paused }));
await p.click("#a-test"); await sleep(300);
console.log("ouvir meu microfone:", JSON.stringify(ouvir), "depois:", await p.evaluate(() => document.querySelector("#a-test").textContent));
// intensity slider visibility
await p.evaluate(() => { const f = document.querySelector("#audio-form"); f.querySelector('input[name="suppression"][value="dfn"]').click(); if (f.nsAuto.checked) f.nsAuto.click(); });
await sleep(800);
console.log("barra de intensidade visível:", await p.evaluate(() => !document.querySelector("#a-nslevel-row").hidden));
await p.screenshot({ path: "/t/voz.png", fullPage: false });
console.log("erros no console:", errors.length ? errors.join("\n") : "nenhum");
await b.close();
