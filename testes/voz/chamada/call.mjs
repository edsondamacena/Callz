import { chromium } from "playwright";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const args = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"];
const bA = await chromium.launch({ args: [...args, "--use-file-for-fake-audio-capture=/t/mix2.wav"] });
const bB = await chromium.launch({ args: [...args, "--use-file-for-fake-audio-capture=/t/silence.wav"] });
async function user(b, name, pass) {
  const ctx = await b.newContext({ permissions: ["microphone"], bypassCSP: true });
  await ctx.addInitScript(() => localStorage.setItem("opencall_micSetup", JSON.stringify("ok")));
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error" && !/favicon|404/.test(m.text())) errors.push(name + ": " + m.text().slice(0, 250)); });
  p.on("pageerror", (e) => errors.push(name + " pageerror: " + e.message));
  await p.goto("http://127.0.0.1:8088/");
  await p.evaluate(async ([u, pw]) => {
    let tok = "";
    const j = (m, url, b) => fetch(url, { method: m, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(b) }).then((r) => r.json());
    tok = (await j("POST", "/api/login", { username: u, password: pw })).token;
    const c = await j("POST", "/api/me/password", { current: pw, new: pw + "-novo!" });
    localStorage.setItem("opencall_token", c.token || tok);
  }, [name, pass]);
  await p.reload(); await sleep(2500);
  await p.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));
  return p;
}
const A = await user(bA, "teste", "Senha-Inicial-123");
const B = await user(bB, "teste2", "Senha-Inicial-123");
const join = (p) => p.evaluate(async () => { const st = eval("S"); const c = st.channels[0]; await eval("joinChannel")(c); return c.name; });
console.log("sala:", await join(A), await join(B));
await sleep(5000);
const measure = () => B.evaluate(async () => {
  const st = eval("S");
  const rp = [...st.room.remoteParticipants.values()][0];
  const pub = rp && [...rp.audioTrackPublications.values()][0];
  const t = pub?.track?.mediaStreamTrack;
  if (!t) return { erro: "B não recebeu o áudio de A", participantes: st.room.remoteParticipants.size };
  const ac = new AudioContext();
  const an = ac.createAnalyser(); an.fftSize = 2048;
  ac.createMediaStreamSource(new MediaStream([t])).connect(an);
  const buf = new Float32Array(2048), lv = [];
  const t0 = performance.now();
  while (performance.now() - t0 < 25000) {
    an.getFloatTimeDomainData(buf); let s = 0; for (const v of buf) s += v * v;
    lv.push(10 * Math.log10(s / buf.length + 1e-12)); await new Promise((r) => setTimeout(r, 100));
  }
  ac.close(); lv.sort((a, b) => a - b);
  const pc = (k) => +lv[Math.floor(lv.length * k)].toFixed(1);
  return { silencio_ou_TV_p10: pc(0.1), p30: pc(0.3), mediana: pc(0.5), voz_p90: pc(0.9) };
});
async function modeA(prefs) {
  return A.evaluate(async (pr) => {
    const AP = eval("AudioPrefs"); AP.set({ ...AP.get(), ...pr });
    await eval("publishMic")();
    await new Promise((r) => setTimeout(r, 3000));
    const pipe = eval("mic").pipeline;
    return { dfn: !!pipe?.dfn, dfnFalhou: !!pipe?.dfnFailed, gate: !!pipe?.gate, info: pipe?.dfnInfo || null };
  }, prefs);
}
for (const [nome, pr] of [
  ["do navegador", { suppression: "browser", gate: false, agc: false }],
  ["IA leve", { suppression: "rnnoise", gate: false, agc: false }],
  ["IA forte", { suppression: "dfn", gate: false, agc: false }],
  ["IA forte + gate auto", { suppression: "dfn", gate: true, gateAuto: true, agc: false }],
]) {
  const st = await modeA(pr);
  console.log(nome.padEnd(22), JSON.stringify(st), JSON.stringify(await measure()));
}
// leave and rejoin with IA forte: pipeline rebuilt cleanly, no leaks/errors
await A.evaluate(() => eval("hangUp")());
await sleep(1500);
await join(A); await sleep(4000);
console.log("reentrou com IA forte:", JSON.stringify(await A.evaluate(() => { const p = eval("mic").pipeline; return { dfn: !!p?.dfn, falhou: !!p?.dfnFailed }; })));
const m = await A.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) + " MB" : "?");
console.log("memória JS de A:", m);
console.log("erros:", errors.length ? errors.join("\n") : "nenhum");
await bA.close(); await bB.close();
