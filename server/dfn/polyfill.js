// ---- Opencall: what the wasm-bindgen glue expects but an AudioWorklet lacks ----
if (typeof TextDecoder === "undefined") {
  globalThis.TextDecoder = class {
    decode(bytes) {
      if (!bytes) return "";
      const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer || bytes);
      let s = "";
      for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
      try { return decodeURIComponent(escape(s)); } catch { return s; }
    }
  };
}
if (typeof TextEncoder === "undefined") {
  globalThis.TextEncoder = class {
    encode(str) { return Uint8Array.from(unescape(encodeURIComponent(String(str))), (c) => c.charCodeAt(0)); }
  };
}
if (!globalThis.crypto) {
  // Only used to seed hash maps; no security depends on it.
  globalThis.crypto = { getRandomValues(a) { for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 256) | 0; return a; } };
}
