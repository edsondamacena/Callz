// ---- Opencall: DeepFilterNet 3 inside an AudioWorklet ----
// Appended after the wasm-bindgen glue (see server/dfn/build.sh). Receives the
// df_bg.wasm bytes in processorOptions.wasm (the model is built into it).
//
// Port messages in:  { auto, attenLim }  (strength)  |  { destroy: true }
// Port messages out: { floor, attenLim } a few times a second  |  { error }
//
// "auto": the attenuation limit follows the room noise measured on the input:
// a quiet room gets a gentle limit (natural voice), a noisy one (TV, street)
// the full suppression.

const AUTO_QUIET_DB = -68, AUTO_LOUD_DB = -42;
const AUTO_MIN_LIM = 18, AUTO_MAX_LIM = 100;

class OcDeepFilterNet extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    // Until the model is up (a fraction of a second) the sound passes through untouched.
    this.ok = false;
    this.lim = Number(o.attenLim) || 100;
    this.auto = o.auto !== false;
    wasm_bindgen(o.wasm).then(() => {
      if (this.dead) return;
      this.curLim = this.auto ? 40 : this.lim;
      this.st = wasm_bindgen.df_create(new Uint8Array(0), this.curLim);
      // Post filter: a little extra attenuation of what is left between words.
      if (o.pfBeta !== undefined) wasm_bindgen.df_set_post_filter_beta(this.st, Number(o.pfBeta));
      this.hop = wasm_bindgen.df_get_frame_length(this.st);
      this.inBuf = new Float32Array(this.hop);
      this.inN = 0;
      // Output ring, primed with one hop of silence so a 128-sample block is always ready.
      this.ring = new Float32Array(this.hop * 8);
      this.rr = 0;
      this.rw = this.hop;
      this.avail = this.hop;
      this.floor = -60;
      this.frames = 0;
      this.ok = true;
      this.port.postMessage({ ready: true, hop: this.hop });
    }).catch((e) => this.port.postMessage({ error: String((e && e.message) || e) }));
    this.port.onmessage = (e) => {
      const d = e.data || {};
      if (d.destroy) { this.dead = true; this.free(); return; }
      if ("auto" in d) this.auto = !!d.auto;
      if ("attenLim" in d) this.lim = Number(d.attenLim) || 100;
      if (this.ok && !this.auto) this.setLim(this.lim);
    };
  }

  setLim(v) {
    if (Math.abs(v - this.curLim) < 0.5) return;
    this.curLim = v;
    wasm_bindgen.df_set_atten_lim(this.st, v);
  }

  free() {
    if (this.st) { try { wasm_bindgen.__wbg_dfstate_free?.(this.st); } catch {} }
    this.st = 0;
    this.ok = false;
  }

  frame() {
    const x = this.inBuf;
    let sum = 0;
    for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
    const db = sum > 0 ? 10 * Math.log10(sum / x.length) : -100;
    if (db > -99) {
      const dt = x.length / sampleRate;
      if (db < this.floor) this.floor += (db - this.floor) * 0.05;
      else this.floor += Math.min(db - this.floor, 1.2 * dt);
      this.floor = Math.min(-20, Math.max(-95, this.floor));
    }
    if (this.auto && (++this.frames % 25 === 0)) {
      const k = Math.min(1, Math.max(0, (this.floor - AUTO_QUIET_DB) / (AUTO_LOUD_DB - AUTO_QUIET_DB)));
      this.setLim(Math.round(AUTO_MIN_LIM + k * (AUTO_MAX_LIM - AUTO_MIN_LIM)));
    }
    if (this.frames % 40 === 0) this.port.postMessage({ floor: this.floor, attenLim: this.curLim });

    const y = wasm_bindgen.df_process_frame(this.st, x);
    const ring = this.ring, len = ring.length;
    for (let i = 0; i < y.length; i++) { ring[this.rw] = y[i]; this.rw = (this.rw + 1) % len; }
    this.avail = Math.min(len, this.avail + y.length);
  }

  process(inputs, outputs) {
    const out = outputs[0] && outputs[0][0];
    if (!out) return true;
    const inp = inputs[0] && inputs[0][0];
    if (!this.ok) { if (inp) out.set(inp); else out.fill(0); return true; }
    if (inp) {
      try {
        for (let i = 0; i < inp.length; i++) {
          this.inBuf[this.inN++] = inp[i];
          if (this.inN === this.hop) { this.frame(); this.inN = 0; }
        }
      } catch (e) {
        // The model failed (out of memory, a panic): keep the voice going without it.
        this.ok = false;
        this.port.postMessage({ error: String((e && e.message) || e) });
        out.set(inp);
        return true;
      }
    }
    const ring = this.ring, len = ring.length;
    for (let i = 0; i < out.length; i++) {
      if (this.avail > 0) { out[i] = ring[this.rr]; this.rr = (this.rr + 1) % len; this.avail--; }
      else out[i] = 0;
    }
    return true;
  }
}

registerProcessor("oc-deepfilternet", OcDeepFilterNet);
