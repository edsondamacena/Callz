"use strict";
// Bridge between the OpenCall page and the desktop app: version, self-update
// status and whether a call is going on (updates install only outside calls).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("OpenCallDesktop", {
  version: ipcRenderer.sendSync("app:version"),
  platform: process.platform,
  checkForUpdates: () => ipcRenderer.send("upd:check"),
  installUpdate: () => ipcRenderer.send("upd:install"),
  callState: (inCall) => ipcRenderer.send("call:state", !!inCall),
  quit: () => ipcRenderer.send("app:quit"),
  // Start with the computer (opens hidden in the tray).
  autostart: {
    get: () => ipcRenderer.sendSync("autostart:get"),
    set: (on) => ipcRenderer.invoke("autostart:set", !!on),
  },
  talking: (on) => ipcRenderer.send("tray:talking", !!on),
  // Tray icon next to the clock: mic muted, sound muted, streaming.
  trayState: (o) => ipcRenderer.send("tray:state", { inCall: !!o?.inCall, mic: !!o?.mic, deaf: !!o?.deaf, live: !!o?.live }),
  // Push to talk with the app in the background.
  ptt: {
    set: (code) => ipcRenderer.invoke("ptt:set", code ?? null),
    onPress: (cb) => ipcRenderer.on("ptt:press", (_e, down) => cb(!!down)),
  },
  // Linux: computer sound for the live (resolves to the input's label, or null).
  systemAudio: process.platform === "linux" ? {
    start: () => ipcRenderer.invoke("sysaudio:start"),
    stop: () => ipcRenderer.send("sysaudio:stop"),
  } : null,
  onUpdate: (cb) => {
    ipcRenderer.on("upd:status", (_e, st) => cb(st));
    ipcRenderer.send("upd:hello");
  },
});
