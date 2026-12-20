"use strict";

// Microphone processing chain and audio preferences.
//   mic -> input gain -> [RNNoise | DeepFilterNet] -> analyser (meter) -> [noise gate] -> published track

const AUDIO_DEFAULTS = {
  inputId: "default",
  outputId: "default",
  inputGain: 100,        // %
  suppression: "browser", // "browser" (lightest) | "rnnoise" | "dfn" (DeepFilterNet, strongest) | "off"
  nsAuto: true,          // DeepFilterNet strength follows the room noise
  nsLevel: 70,           // manual DeepFilterNet strength, %
  echo: true,
  agc: true,
  gate: false,           // a hard gate clips word endings; opt-in
  gateAuto: true,        // the gate's threshold follows the room noise (like Discord)
  gateDb: -60,           // dBFS where the gate opens (manual sensitivity)
  gateHold: 600,         // ms the gate stays open after you stop talking
  quality: "normal",     // "economia" | "normal" | "alta"
  outputVol: 100,        // %
};

const PREFS_VERSION = 3;
const AudioPrefs = {
  get() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("opencall_audio") || "{}"); } catch {}
    // v1 turned the gate on by default; let those users start from the new default.
    const v = saved.v || 1;
    if (v < 2) { delete saved.gate; delete saved.gateDb; }
    if (v < 3) delete saved.suppression; // default moved to the lighter browser processing
    // Gate already set by hand before the automatic sensitivity existed: keep it manual.
    if (saved.gate && !("gateAuto" in saved)) saved.gateAuto = false;

    return { ...AUDIO_DEFAULTS, ...saved };
  },
  set(p) { localStorage.setItem("opencall_audio", JSON.stringify({ ...p, v: PREFS_VERSION })); },
};

const RNNOISE = "@sapphi-red/web-noise-suppressor/rnnoise";
const GATE = "oc-gate";
const DFN = "oc-deepfilternet";

// DeepFilterNet 3 (vendor/dfn): the strongest suppressor, also against voices and
// TV in the background. Needs WASM SIMD and a fair amount of CPU, so phones don't get it.
const DFN_OK = !/Android|iPhone|iPad/i.test(navigator.userAgent) && typeof AudioWorkletNode !== "undefined";
let dfnWasm = null;
function loadDfn() {
  dfnWasm ||= fetch("vendor/dfn/df_bg.wasm")
    .then((r) => { if (!r.ok) throw new Error("df_bg.wasm " + r.status); return r.arrayBuffer(); })
    .catch((e) => { dfnWasm = null; throw e; });
  return dfnWasm;
}
// Strength (0–100 %) -> DeepFilterNet attenuation limit in dB (100 % = no limit).
const dfnLimit = (level) => (Number(level) >= 100 ? 100 : 6 + Number(level) * 0.6);

// Smallest module using a SIMD opcode; validates only where WASM SIMD exists.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let rnnoiseWasm = null;
async function loadRnnoise() {
  if (!rnnoiseWasm) {
    const url = WebAssembly.validate(SIMD_PROBE) ? "vendor/nsup/rnnoise_simd.wasm" : "vendor/nsup/rnnoise.wasm";
    rnnoiseWasm = await (await fetch(url)).arrayBuffer();
  }
  return rnnoiseWasm;
}

// Inputs that record what the computer plays instead of a microphone. With one of
// these as the default, everyone hears the call (and the person's music) echoed back.
// "OpenCall-Live" is the Linux app's own input for the live's sound.
const LOOPBACK = /monitor of|^monitor|stereo mix|mixagem est[eé]reo|mix est[eé]reo|loopback|what u hear|wave out|cable output|voicemeeter out|blackhole|soundflower|opencall-live/i;
const isLoopback = (label) => LOOPBACK.test(label || "");

// With nothing to do in Web Audio the mic track is published as-is: lowest
// latency and CPU, and the browser's own echo cancellation sees it untouched.
const micDirect = (p) => !["rnnoise", "dfn"].includes(p.suppression) && !p.gate && Number(p.inputGain) === 100;

class MicPipeline {
  async start(p) {
    if (p.suppression === "dfn" && !DFN_OK) p = { ...p, suppression: "rnnoise" };
    const audio = {
      echoCancellation: p.echo,
      noiseSuppression: p.suppression === "browser",
      autoGainControl: p.agc,
      channelCount: 1,
    };
    if (p.inputId && p.inputId !== "default") audio.deviceId = { exact: p.inputId };
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio });
    } catch (e) {
      if (e.name === "OverconstrainedError" && audio.deviceId) {
        delete audio.deviceId; // the saved device was unplugged
        this.stream = await navigator.mediaDevices.getUserMedia({ audio });
      } else throw e;
    }
    // Never publish a "system sound" input: switch to a real microphone if there is one.
    const got = this.stream.getAudioTracks()[0]?.label;
    if (isLoopback(got)) {
      const real = (await listDevices()).inputs.find((d) => d.deviceId !== "default" && d.deviceId !== "communications");
      if (real) {
        this.stream.getTracks().forEach((t) => t.stop());
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: real.deviceId } } });
        this.swapped = { from: got, to: real.label };
      } else {
        this.loopbackOnly = got;
      }
    }
    const ctx = (this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" }));
    await ctx.audioWorklet.addModule("vendor/oc/gate-worklet.js");

    const src = ctx.createMediaStreamSource(this.stream);
    if (micDirect(p)) {
      // Side branch only for the level meter.
      this.direct = true;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.buf = new Float32Array(this.analyser.fftSize);
      src.connect(this.analyser);
      return this.stream.getAudioTracks()[0];
    }
    // Downmix to mono up front: RNNoise and the gate only process channel 0, so a
    // stereo mic would otherwise come out with a silent right channel.
    this.gain = ctx.createGain();
    this.gain.channelCount = 1;
    this.gain.channelCountMode = "explicit";
    this.gain.channelInterpretation = "speakers";
    this.gain.gain.value = p.inputGain / 100;
    src.connect(this.gain);
    let last = this.gain;

    if (p.suppression === "rnnoise") {
      try {
        const wasm = await loadRnnoise();
        await ctx.audioWorklet.addModule("vendor/nsup/rnnoise-worklet.js");
        this.rnnoise = new AudioWorkletNode(ctx, RNNOISE, { processorOptions: { maxChannels: 1, wasmBinary: wasm } });
        last.connect(this.rnnoise);
        last = this.rnnoise;
      } catch (e) {
        console.warn("RNNoise indisponível, seguindo sem:", e);
      }
    }

    if (p.suppression === "dfn") {
      try {
        const wasm = await loadDfn();
        await ctx.audioWorklet.addModule("vendor/dfn/dfn-worklet.js");
        this.dfn = new AudioWorkletNode(ctx, DFN, {
          numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
          processorOptions: { wasm, auto: p.nsAuto !== false, attenLim: dfnLimit(p.nsLevel) },
        });
        this.dfn.port.onmessage = (e) => {
          if (e.data?.error) {
            console.warn("DeepFilterNet:", e.data.error);
            if (!this.dfnFailed) { this.dfnFailed = true; this.onDfnFail?.(); }
          } else if (!e.data?.ready) this.dfnInfo = e.data;
        };
        last.connect(this.dfn);
        last = this.dfn;
      } catch (e) {
        console.warn("DeepFilterNet indisponível, seguindo sem:", e);
        this.dfnFailed = true;
      }
    }

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.buf = new Float32Array(this.analyser.fftSize);
    last.connect(this.analyser);
    this.preGate = last;
    this.dest = ctx.createMediaStreamDestination();
    this.dest.channelCount = 1;
    this.setGate(p);
    return this.dest.stream.getAudioTracks()[0];
  }

  setGate(p) {
    if (!this.ctx || this.direct) return;
    const opts = { auto: p.gateAuto !== false, openDb: Number(p.gateDb), holdMs: Number(p.gateHold) || 600 };
    if (p.gate && this.gate) { this.gate.port.postMessage(opts); return; }
    if (this.gate) {
      this.preGate.disconnect(this.gate);
      this.gate.disconnect();
      this.gate = null;
    } else {
      try { this.preGate.disconnect(this.dest); } catch {}
    }
    if (p.gate) {
      this.gate = new AudioWorkletNode(this.ctx, GATE, { outputChannelCount: [1], processorOptions: opts });
      this.gate.port.onmessage = (e) => { this.gateInfo = e.data; };
      this.preGate.connect(this.gate);
      this.gate.connect(this.dest);
    } else {
      this.preGate.connect(this.dest);
    }
  }

  // DeepFilterNet strength, live.
  setNs(p) {
    this.dfn?.port.postMessage({ auto: p.nsAuto !== false, attenLim: dfnLimit(p.nsLevel) });
  }

  setGain(pct) {
    if (this.gain) this.gain.gain.setTargetAtTime(pct / 100, this.ctx.currentTime, 0.02);
  }

  // Level the gate sees, in dBFS (-100 when silent).
  levelDb() {
    if (!this.analyser) return -100;
    if (this.ctx?.state === "suspended") this.ctx.resume().catch(() => {});
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
  }

  outputStream() { return this.dest?.stream || this.stream; }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.dest?.stream.getTracks().forEach((t) => t.stop());
    this.rnnoise?.port.postMessage("destroy");
    this.dfn?.port.postMessage({ destroy: true });
    this.ctx?.close().catch(() => {});
    Object.assign(this, { stream: null, ctx: null, rnnoise: null, dfn: null, gate: null, gateInfo: null, dfnInfo: null, analyser: null, dest: null, direct: false });
  }
}

async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return {
    inputs: all.filter((d) => d.kind === "audioinput" && !isLoopback(d.label)),
    outputs: all.filter((d) => d.kind === "audiooutput"),
  };
}

// How the voice is sent: bitrate, and whether silence is skipped (DTX).
const VOICE_QUALITY = {
  economia: { maxBitrate: 24000, dtx: true },
  // DTX together with RED made the receiver hold twice the audio (about 64 ms instead of 30),
  // so normal voice keeps sending through silences; economia still saves the bandwidth.
  normal: { maxBitrate: 48000, dtx: false },
  alta: { maxBitrate: 96000, dtx: false },
};

const canPickOutput = "setSinkId" in HTMLMediaElement.prototype;
