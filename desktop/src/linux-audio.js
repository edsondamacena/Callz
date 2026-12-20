"use strict";
// Computer sound for the live on Linux, without the call's own voices.
// Chromium can only "loopback" on Windows, and the monitor of the speakers would
// also carry everyone's voices back to them. So, like Discord: a private virtual
// input ("OpenCall-Live") receives a copy of every app's sound except ours, and
// the page records it as the live's audio track. Needs PipeWire
// (pactl + pw-dump + pw-link, present on any desktop using it).
const { execFile } = require("child_process");

const SINK = "opencall_live";
const LABEL = "OpenCall-Live";

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 5000, maxBuffer: 64 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(String(out))));
});

let sinkModule = null; // pactl module id while sharing
let timer = null;
let ownPids = () => new Set();
let available = null;

async function isAvailable() {
  if (available === null) {
    try {
      await Promise.all([run("pactl", ["--version"]), run("pw-link", ["--version"]), run("pw-dump", ["--version"])]);
      available = true;
    } catch { available = false; }
  }
  return available;
}

// The sink and its links vanish with the module; an app that crashed mid-live
// leaves the module behind, so clear any old one first.
async function unloadStale() {
  try {
    const out = await run("pactl", ["list", "short", "modules"]);
    for (const line of out.split("\n")) {
      if (line.includes("sink_name=" + SINK)) await run("pactl", ["unload-module", line.split("\t")[0]]).catch(() => {});
    }
  } catch {}
}

function side(ch) {
  if (/^(FL|RL|SL|AUX0)$/.test(ch)) return ["FL"];
  if (/^(FR|RR|SR|AUX1)$/.test(ch)) return ["FR"];
  return ["FL", "FR"]; // mono, center, LFE
}

// Adds the missing links from every other app's sound to our sink.
async function sync() {
  let graph;
  try { graph = JSON.parse(await run("pw-dump", [])); } catch { return; }
  const props = (o) => o.info?.props || {};
  const sink = graph.find((o) => o.type === "PipeWire:Interface:Node" && props(o)["node.name"] === SINK);
  if (!sink) return;
  const mine = ownPids();
  // Pulse clients (Chromium) put the pid on the stream; native ones only on the client.
  const clientPid = new Map(graph.filter((o) => o.type === "PipeWire:Interface:Client")
    .map((o) => [o.id, Number(props(o)["application.process.id"])]));
  const streams = new Set(graph.filter((o) => {
    const p = props(o);
    if (o.type !== "PipeWire:Interface:Node" || p["media.class"] !== "Stream/Output/Audio") return false;
    const pid = Number(p["application.process.id"]) || clientPid.get(p["client.id"]);
    return !mine.has(pid);
  }).map((o) => o.id));
  const ports = graph.filter((o) => o.type === "PipeWire:Interface:Port");
  const inputs = {};
  for (const o of ports) {
    const p = props(o);
    if (p["node.id"] === sink.id && p["port.direction"] === "in") inputs[p["audio.channel"]] = o.id;
  }
  const linked = new Set(graph.filter((o) => o.type === "PipeWire:Interface:Link")
    .map((o) => `${o.info?.["output-port-id"]}>${o.info?.["input-port-id"]}`));
  const todo = [];
  for (const o of ports) {
    const p = props(o);
    if (!streams.has(p["node.id"]) || p["port.direction"] !== "out") continue;
    for (const s of side(p["audio.channel"] || "")) {
      const to = inputs[s];
      if (to && !linked.has(`${o.id}>${to}`)) todo.push(run("pw-link", [String(o.id), String(to)]).catch(() => {}));
    }
  }
  await Promise.all(todo);
}

async function start() {
  if (!(await isAvailable())) return null;
  await stop();
  await unloadStale();
  try {
    // A virtual input rather than an output: Chromium hides "monitor" sources.
    sinkModule = (await run("pactl", ["load-module", "module-null-sink", "media.class=Audio/Source/Virtual",
      "sink_name=" + SINK, "channel_map=front-left,front-right",
      "sink_properties=device.description=" + LABEL])).trim();
  } catch (e) {
    console.error("linux audio:", e);
    return null;
  }
  await sync();
  // New apps (a game opened mid-live) are picked up within a second.
  timer = setInterval(() => { sync().catch(() => {}); }, 1000);
  return LABEL;
}

async function stop() {
  clearInterval(timer);
  timer = null;
  if (sinkModule) {
    const id = sinkModule;
    sinkModule = null;
    await run("pactl", ["unload-module", id]).catch(() => {});
  }
}

function setOwnPids(fn) { ownPids = fn; }

module.exports = { isAvailable, start, stop, unloadStale, setOwnPids, LABEL };
