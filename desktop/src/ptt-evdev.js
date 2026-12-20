"use strict";
// Push to talk on Linux under Wayland: there no app may listen to keys typed
// into other windows, so this reads the keyboards and mice straight from
// /dev/input (the user must be allowed to: group "input"). It only reads; the
// key still reaches the game. Runs as its own process (ELECTRON_RUN_AS_NODE),
// as every device holds a blocking read.
//
//   argv[2] = Linux key code to watch. Prints "1" (pressed) / "0" (released),
//   or "noperm" and exits when no device can be opened.
const fs = require("fs");
const path = require("path");

const CODE = Number(process.argv[2]);
const DIR = "/dev/input";
const EV_KEY = 1;
const SIZE = 24; // struct input_event on 64-bit: timeval (16) + type, code (2 + 2) + value (4)

const open = new Map(); // path -> stream
const down = new Set(); // devices holding the key
let last = "0";
let everOpened = false;

function report() {
  const now = down.size ? "1" : "0";
  if (now !== last) { last = now; process.stdout.write(now + "\n"); }
}

function watch(p) {
  let fd;
  try { fd = fs.openSync(p, "r"); } catch { return false; }
  everOpened = true;
  const s = fs.createReadStream(null, { fd, highWaterMark: SIZE * 64 });
  let rest = Buffer.alloc(0);
  s.on("data", (chunk) => {
    const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    let i = 0;
    for (; i + SIZE <= buf.length; i += SIZE) {
      if (buf.readUInt16LE(i + 16) !== EV_KEY || buf.readUInt16LE(i + 18) !== CODE) continue;
      const v = buf.readInt32LE(i + 20); // 1 down, 0 up, 2 repeat
      if (v === 0) down.delete(p); else down.add(p);
    }
    rest = buf.subarray(i);
    report();
  });
  const gone = () => { open.delete(p); down.delete(p); report(); };
  s.on("error", gone);
  s.on("close", gone);
  open.set(p, s);
  return true;
}

function scan() {
  let names = [];
  try { names = fs.readdirSync(DIR); } catch {}
  for (const n of names) {
    if (!/^event\d+$/.test(n)) continue;
    const p = path.join(DIR, n);
    if (!open.has(p)) watch(p);
  }
}

if (!Number.isInteger(CODE) || CODE <= 0) process.exit(2);
scan();
if (!everOpened) { process.stdout.write("noperm\n"); process.exit(0); }
// Keyboards and mice plugged in later.
setInterval(scan, 3000);
// The app went away: stop too.
process.stdin.on("end", () => process.exit(0));
process.stdin.resume();
