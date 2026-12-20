"use strict";
// Opencall noise gate: transmits only while you talk.
//  - 10 ms look-ahead: the decision is taken on the live input and applied to a
//    slightly delayed copy, so the first syllable is never cut.
//  - Smooth gain (fast attack, slow release) instead of a hard on/off, so word
//    endings fade out naturally.
//  - "auto": the open threshold follows the room, like Discord's automatic input
//    sensitivity. It sits above the background noise and also remembers how loud
//    *your* voice is (the loudest thing near the mic), so a TV or people talking
//    further away, quieter than you, don't open it.
// Options (processorOptions or port messages): { auto, openDb, holdMs }.
// Posts { floor, openAt, open } about 8 times a second for the level meter.

const LOOKAHEAD_S = 0.01;
const ATTACK_S = 0.004;
const RELEASE_S = 0.14;
const AUTO_MARGIN_DB = 11;   // voice must be this far above the room
const AUTO_BELOW_VOICE_DB = 18; // ...and no further than this below your usual voice
const AUTO_MIN_DB = -72;     // never open on near-silence
const AUTO_MAX_DB = -30;     // never demand more than this (soft talkers)
const HYSTERESIS_DB = 6;

class OcGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.apply(options.processorOptions || {});
    this.port.onmessage = (e) => this.apply(e.data || {});
    const look = Math.round(sampleRate * LOOKAHEAD_S);
    this.delay = new Float32Array(look + 256);
    this.w = look;      // write index; read index starts at 0
    this.r = 0;
    this.floor = -60;
    this.env = -100;
    this.voice = -40;   // remembered level of your voice
    this.open = false;
    this.holdLeft = 0;
    this.g = 0;
    this.att = 1 - Math.exp(-1 / (ATTACK_S * sampleRate));
    this.rel = 1 - Math.exp(-1 / (RELEASE_S * sampleRate));
    this.sinceReport = 0;
  }

  apply(p) {
    if ("auto" in p) this.auto = !!p.auto;
    if ("openDb" in p) this.openDb = Number(p.openDb);
    if ("holdMs" in p) this.holdS = Math.max(0.05, Number(p.holdMs) / 1000);
    if (this.openDb === undefined || Number.isNaN(this.openDb)) this.openDb = -60;
    if (!this.holdS) this.holdS = 0.6;
  }

  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0];
    const out = outputs[0] && outputs[0][0];
    if (!out) return true;
    if (!inp) { out.fill(0); return true; }
    const n = inp.length;
    const dt = n / sampleRate;

    let sum = 0;
    for (let i = 0; i < n; i++) sum += inp[i] * inp[i];
    const db = sum > 0 ? Math.max(-100, 10 * Math.log10(sum / n)) : -100;

    // Room noise: falls quickly to quieter moments, rises slowly (slower still
    // while you talk), so speech barely moves it but a TV turned on is learned
    // within seconds.
    if (db > -99) {
      if (db < this.floor) this.floor += (db - this.floor) * 0.05;
      else this.floor += Math.min(db - this.floor, (this.open ? 0.4 : 1.5) * dt);
      this.floor = Math.min(-25, Math.max(-90, this.floor));
    }

    // Your voice: a 20 ms envelope; the remembered level jumps up to it and fades
    // very slowly (about 3 dB a minute), so pauses don't lower the bar.
    this.env += (db - this.env) * Math.min(1, dt / 0.02);
    if (this.env > this.voice) this.voice += (this.env - this.voice) * 0.25;
    else this.voice -= 0.05 * dt;
    this.voice = Math.max(this.voice, this.floor + AUTO_MARGIN_DB);

    const openAt = this.auto
      ? Math.min(AUTO_MAX_DB, Math.max(AUTO_MIN_DB, this.floor + AUTO_MARGIN_DB, this.voice - AUTO_BELOW_VOICE_DB))
      : this.openDb;
    const closeAt = openAt - HYSTERESIS_DB;
    if (db > openAt) { this.open = true; this.holdLeft = this.holdS; }
    else if (this.open && db > closeAt) this.holdLeft = this.holdS;
    else if (this.open) { this.holdLeft -= dt; if (this.holdLeft <= 0) this.open = false; }

    const target = this.open ? 1 : 0;
    const k = target > this.g ? this.att : this.rel;
    const buf = this.delay, len = buf.length;
    for (let i = 0; i < n; i++) {
      buf[this.w] = inp[i];
      this.w = (this.w + 1) % len;
      this.g += (target - this.g) * k;
      out[i] = buf[this.r] * this.g;
      this.r = (this.r + 1) % len;
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);

    this.sinceReport += dt;
    if (this.sinceReport > 0.12) {
      this.sinceReport = 0;
      this.port.postMessage({ floor: this.floor, openAt, open: this.open });
    }
    return true;
  }
}

registerProcessor("oc-gate", OcGate);
