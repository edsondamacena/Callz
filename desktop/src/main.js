"use strict";
// Callz (ex-OpenCall) desktop: a thin Chromium shell around https://opencall.ddns.net.
// The UI always comes from the server, so app updates there need no reinstall.
// What the shell adds: its own screen picker (no "Stop sharing" bar), system
// sound capture on Windows, tray icon, mute shortcut, and keeps running in the
// background without the browser throttling audio. It also updates itself
// (electron-updater, from the server's /downloads/) and, when minimized, keeps
// the live being watched in a floating window.

const { app, BrowserWindow, Tray, Menu, session, desktopCapturer, ipcMain, shell, globalShortcut, nativeImage, Notification, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
let autoUpdater = null;
try { ({ autoUpdater } = require("electron-updater")); } catch { /* dev run without it */ }

const APP_URL = process.env.OPENCALL_URL || "https://opencall.ddns.net/";
const ORIGIN = new URL(APP_URL).origin;
const IS_WIN = process.platform === "win32";
const IS_LINUX = process.platform === "linux";
const WAYLAND = IS_LINUX && (process.env.XDG_SESSION_TYPE === "wayland" || !!process.env.WAYLAND_DISPLAY);

// Callz (ex-OpenCall): the data folder keeps the old name, so login, shortcuts and settings
// survive the rename (%APPDATA%\OpenCall, ~/.config/OpenCall).
app.setPath("userData", path.join(app.getPath("appData"), "OpenCall"));

if (IS_LINUX) {
  // Screen capture on Wayland goes through the desktop portal (PipeWire).
  app.commandLine.appendSwitch("enable-features", "WebRTCPipeWireCapturer");
}
// Chromium takes a single --disable-features list.
// The mic's automatic gain stays inside the app: it must not move the system's
// microphone level (a headset mic was found turned down to 9% by it).
const disabledFeatures = ["WebRtcAllowInputVolumeAdjustment"];
// "--captura-wgc" (test shortcut): whole-screen capture through Windows Graphics Capture,
// Chromium's default, to compare with Desktop Duplication on fullscreen games.
if (IS_WIN && !process.argv.includes("--captura-wgc")) {
  // Whole-screen capture through Desktop Duplication (the classic path) instead of
  // Windows Graphics Capture: WGC attaches to the game being shown, and fullscreen
  // games such as CS2 lose their mouse cursor in the menus while it runs.
  // Window capture keeps WGC: without it a game window comes out black.
  disabledFeatures.push("AllowWgcScreenCapturer");
}
app.commandLine.appendSwitch("disable-features", disabledFeatures.join(","));
app.setAppUserModelId("net.ddns.opencall");

// "opencall --quit" (the dock's "Fechar aplicativo", the Windows jump list)
// closes the running app; the X only minimizes it.
const QUIT_ARG = "--quit";
// Asking for the lock is what tells the running app; with nothing running, just leave.
if (!app.requestSingleInstanceLock() || process.argv.includes(QUIT_ARG)) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => (argv.includes(QUIT_ARG) ? quitApp() : showMain()));
}

// Started with the computer: open straight to the tray, no window.
const HIDDEN_ARG = "--hidden";
const LINUX_AUTOSTART = path.join(os.homedir(), ".config", "autostart", "opencall.desktop");
function getAutostart() {
  if (IS_LINUX) return fs.existsSync(LINUX_AUTOSTART);
  return app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin;
}
function setAutostart(on) {
  try {
    if (IS_LINUX) {
      if (!on) { fs.rmSync(LINUX_AUTOSTART, { force: true }); return getAutostart(); }
      // The AppImage path (it can move between updates) or the installed binary.
      const bin = process.env.APPIMAGE || process.execPath;
      const env = process.env.APPIMAGE_EXTRACT_AND_RUN ? "env APPIMAGE_EXTRACT_AND_RUN=1 " : "";
      fs.mkdirSync(path.dirname(LINUX_AUTOSTART), { recursive: true });
      fs.writeFileSync(LINUX_AUTOSTART, [
        "[Desktop Entry]", "Type=Application", "Name=Callz", "Comment=Abre o Callz na bandeja ao ligar o computador",
        `Exec=${env}"${bin}" ${HIDDEN_ARG}`, "Icon=opencall", "Terminal=false", "X-GNOME-Autostart-enabled=true", "",
      ].join("\n"));
    } else {
      app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_ARG] });
    }
  } catch (e) { console.warn("autostart:", e); }
  return getAutostart();
}

// 1.1.22: the exe is now Callz.exe. "Start with Windows" saved by OpenCall.exe points to the
// old file: move it to the new one once.
function migrateAutostart() {
  if (!IS_WIN) return;
  try {
    const old = path.join(path.dirname(process.execPath), "OpenCall.exe");
    if (old.toLowerCase() === process.execPath.toLowerCase()) return;
    if (app.getLoginItemSettings({ path: old, args: [HIDDEN_ARG] }).openAtLogin) {
      app.setLoginItemSettings({ openAtLogin: false, path: old, args: [HIDDEN_ARG] });
      app.setLoginItemSettings({ openAtLogin: true, args: [HIDDEN_ARG] });
    }
  } catch (e) { console.warn("autostart migrate:", e); }
}

let win = null;
let tray = null;
let quitting = false;
function quitApp() { quitting = true; app.quit(); }

const icon = (name) => nativeImage.createFromPath(path.join(__dirname, "..", "build", name));
const sameOrigin = (url) => { try { return new URL(url).origin === ORIGIN; } catch { return false; } };

function showMain() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 860,
    minHeight: 560,
    title: "Callz",
    backgroundColor: "#1e1f22",
    icon: icon("icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false, // keep voice smooth while minimized
      spellcheck: false,
      preload: path.join(__dirname, "preload.js"),
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setUserAgent(win.webContents.getUserAgent() + " OpenCallDesktop/" + app.getVersion());
  win.once("ready-to-show", () => { if (!process.argv.includes(HIDDEN_ARG)) win.show(); });

  // Only our server inside the app; every other link opens in the browser.
  // The one exception is the live's own window ("oc-live", opened blank by the
  // page): a normal window that stays on top and can be any size, unlike the
  // video picture-in-picture, which Chromium caps at about half the screen.
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (frameName === "oc-live" && (url === "" || url === "about:blank")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          title: "Callz · live",
          backgroundColor: "#000000",
          icon: icon("icon.png"),
          autoHideMenuBar: true,
          alwaysOnTop: true,
          resizable: true,
          maximizable: true,
          fullscreenable: true,
          minWidth: 240,
          minHeight: 135,
        },
      };
    }
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", (child) => {
    child.setMenuBarVisibility(false);
    child.setAlwaysOnTop(true, "floating");
    child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!sameOrigin(url) && !url.startsWith("file:")) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMain) => {
    if (isMain && code !== -3 && sameOrigin(url)) win.loadFile(path.join(__dirname, "offline.html"), { query: { url: APP_URL } });
  });

  // Closing keeps the call going: tray on Windows, minimized on Linux (not every
  // Linux desktop shows tray icons, and a hidden window there would be unreachable).
  // Fechando com uma live aberta: pergunta se a live continua numa janelinha
  // (Pop-up) ou se o app só some (Minimizar, a live para de aparecer).
  let semPip = false, perguntando = false;
  const esconder = () => { if (IS_WIN) win.hide(); else win.minimize(); };
  win.on("close", async (e) => {
    if (quitting) return;
    // Already out of sight, so not the X: the dock's "Sair" on a minimized window.
    if (win.isMinimized() || !win.isVisible()) return setImmediate(quitApp);
    e.preventDefault();
    if (perguntando) return;
    const assistindo = await win.webContents.executeJavaScript("!!(window.ocWatching && window.ocWatching())").catch(() => false);
    if (!assistindo) return esconder();
    perguntando = true;
    const { response } = await dialog.showMessageBox(win, {
      type: "question", title: "Callz", message: "Você está assistindo uma live",
      detail: "Pop-up: a live continua numa janelinha por cima das outras.\nMinimizar: o app vai para a barra e a live some da tela (a chamada continua).",
      buttons: ["Pop-up", "Minimizar", "Cancelar"], defaultId: 0, cancelId: 2, noLink: true,
    }).catch(() => ({ response: 2 }));
    perguntando = false;
    if (response === 2 || win.isDestroyed()) return;
    if (response === 1) semPip = true;
    esconder();
  });

  // Minimized or sent to the tray: the live goes on in a floating window.
  // (Opening one needs a user gesture, hence executeJavaScript(..., true).)
  const pip = (on) => {
    if (on && semPip) { semPip = false; return; }
    win.webContents.executeJavaScript(`window.ocAutoPip && window.ocAutoPip(${on})`, true).catch(() => {});
  };
  win.on("minimize", () => pip(true));
  win.on("hide", () => pip(true));
  win.on("restore", () => pip(false));
  win.on("show", () => pip(false));

  // A reloading page sets its talk key again once it is up.
  win.webContents.on("did-start-loading", () => { pttSet(null); linuxAudio?.stop(); });

  win.loadURL(APP_URL);
}

// ---------- self-update ----------
// Installs and reopens by itself as soon as there is no call: silently on
// Windows and AppImage; the .rpm goes through dnf, so Fedora asks for the
// system password.
const upd = { state: "idle", version: null, percent: 0, inCall: false };

function sendUpd(patch) {
  Object.assign(upd, patch);
  if (win && !win.isDestroyed()) win.webContents.send("upd:status", { state: upd.state, version: upd.version, percent: upd.percent });
}

function installIfIdle() {
  if (upd.state !== "ready" || upd.inCall) return;
  quitting = true;
  autoUpdater.quitAndInstall(true, true);
}

function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.setFeedURL({ provider: "generic", url: ORIGIN + "/downloads/" });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => { if (upd.state !== "ready" && upd.state !== "downloading") sendUpd({ state: "checking" }); });
  autoUpdater.on("update-not-available", () => sendUpd({ state: "none" }));
  autoUpdater.on("update-available", (info) => sendUpd({ state: "downloading", version: info.version, percent: 0 }));
  autoUpdater.on("download-progress", (p) => sendUpd({ state: "downloading", percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (info) => { sendUpd({ state: "ready", version: info.version }); setTimeout(installIfIdle, 3000); });
  autoUpdater.on("error", (e) => { console.error("update:", e?.message); if (upd.state !== "ready") sendUpd({ state: "error" }); });
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 30 * 60 * 1000);
}

// ---------- push to talk ----------
// The page only sees keys while it has focus; a system-wide hook keeps the
// talk key working with the app minimized or a game in front. It only
// listens: the key still reaches the other app as usual.
const ptt = { hook: null, failed: false, key: null, mouse: null, down: false };
function domCodeToHook(code, K) {
  if (!code) return null;
  if (/^Key[A-Z]$/.test(code)) return K[code.slice(3)];
  if (/^Digit[0-9]$/.test(code)) return K[code.slice(5)];
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return K[code];
  if (/^Numpad[0-9]$/.test(code)) return K[code];
  const map = {
    ControlLeft: "Ctrl", ControlRight: "CtrlRight", ShiftLeft: "Shift", ShiftRight: "ShiftRight",
    AltLeft: "Alt", AltRight: "AltRight", MetaLeft: "Meta", MetaRight: "MetaRight",
    NumpadMultiply: "NumpadMultiply", NumpadAdd: "NumpadAdd", NumpadSubtract: "NumpadSubtract",
    NumpadDecimal: "NumpadDecimal", NumpadDivide: "NumpadDivide", NumpadEnter: "NumpadEnter",
    IntlBackslash: "Backslash", IntlRo: "Slash",
  };
  return K[map[code] || code] ?? null;
}
function pttSend(down) {
  if (ptt.down === down) return;
  ptt.down = down;
  win?.webContents.send("ptt:press", down);
}
function pttHook() {
  if (ptt.hook || ptt.failed) return ptt.hook;
  try {
    const { uIOhook, UiohookKey } = require("uiohook-napi");
    ptt.K = UiohookKey;
    uIOhook.on("keydown", (e) => { if (ptt.key != null && e.keycode === ptt.key) pttSend(true); });
    uIOhook.on("keyup", (e) => { if (ptt.key != null && e.keycode === ptt.key) pttSend(false); });
    // uiohook: 4 = back, 5 = forward; the page names them Mouse3 / Mouse4.
    uIOhook.on("mousedown", (e) => { if (ptt.mouse != null && e.button === ptt.mouse) pttSend(true); });
    uIOhook.on("mouseup", (e) => { if (ptt.mouse != null && e.button === ptt.mouse) pttSend(false); });
    uIOhook.start();
    ptt.hook = uIOhook;
  } catch (e) {
    // e.g. Linux on Wayland without X: the key then works only with the app in focus.
    console.warn("push-to-talk hook:", e.message);
    ptt.failed = true;
  }
  return ptt.hook;
}
// Windows: no hook at all. In games a low-level hook misses the key: Windows
// drops it silently when it answers late under load, and every mouse move of
// the game goes through it. Reading the key state a few times per frame of
// the call works whatever window is in front.
const winKeys = { api: null, failed: false, timer: null, vk: 0, rawAt: 0, raw: false, rawOn: false, watch: null, warned: new Set() };
function winKeyApi() {
  if (winKeys.api || winKeys.failed) return winKeys.api;
  let koffi, user32;
  try {
    koffi = require("koffi");
    user32 = koffi.load("user32.dll");
    winKeys.api = {
      state: user32.func("short __stdcall GetAsyncKeyState(int vKey)"),
      map: user32.func("uint __stdcall MapVirtualKeyW(uint uCode, uint uMapType)"),
    };
    pttLog("api ok");
  } catch (e) {
    pttLog("api FALHOU: " + e.message);
    winKeys.failed = true;
    return null;
  }
  // Extras: each may fail on its own without taking the key reading down.
  const api = winKeys.api;
  try {
    const RAWINPUTDEVICE = koffi.struct("RAWINPUTDEVICE", { page: "uint16_t", usage: "uint16_t", flags: "uint32_t", target: "uintptr_t" });
    api.register = user32.func("int __stdcall RegisterRawInputDevices(RAWINPUTDEVICE *devs, uint32_t n, uint32_t size)");
    api.rawData = user32.func("uint32_t __stdcall GetRawInputData(uintptr_t h, uint32_t cmd, void *data, void *size, uint32_t header)");
    api.rawSize = koffi.sizeof(RAWINPUTDEVICE);
  } catch (e) { pttLog("raw input indisponível: " + e.message); }
  try {
    const kernel32 = koffi.load("kernel32.dll");
    const advapi32 = koffi.load("advapi32.dll");
    const shell32 = koffi.load("shell32.dll");
    Object.assign(api, {
      fg: user32.func("uintptr_t __stdcall GetForegroundWindow()"),
      fgPid: user32.func("uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hwnd, void *pid)"),
      open: kernel32.func("uintptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)"),
      close: kernel32.func("int __stdcall CloseHandle(uintptr_t h)"),
      self: kernel32.func("uintptr_t __stdcall GetCurrentProcess()"),
      exe: kernel32.func("int __stdcall QueryFullProcessImageNameW(uintptr_t h, uint32_t flags, void *name, void *size)"),
      token: advapi32.func("int __stdcall OpenProcessToken(uintptr_t h, uint32_t access, void *out)"),
      tokenInfo: advapi32.func("int __stdcall GetTokenInformation(uintptr_t tok, int cls, void *buf, uint32_t len, void *ret)"),
      shell: shell32.func("uintptr_t __stdcall ShellExecuteW(uintptr_t hwnd, str16 op, str16 file, str16 params, str16 dir, int show)"),
    });
  } catch (e) { pttLog("aviso de administrador indisponível: " + e.message); api.fg = null; }
  return api;
}

// What push to talk saw, for when it does not work on someone's computer:
// %APPDATA%/OpenCall/ptt-log.txt (folder name kept from OpenCall) (tray > "Registro do push-to-talk"). Only
// the talk key, never other keys.
const PTT_LOG = () => path.join(app.getPath("userData"), "ptt-log.txt");
function pttLog(msg) {
  try {
    const f = PTT_LOG();
    if (fs.existsSync(f) && fs.statSync(f).size > 256 * 1024) fs.renameSync(f, f + ".old");
    fs.appendFileSync(f, new Date().toISOString().replace("T", " ").slice(0, 19) + " " + msg + "\n");
  } catch {}
}
function pttForeground() {
  const api = winKeys.api;
  if (!api?.fg) return "?";
  try {
    const hwnd = api.fg();
    const pidBuf = Buffer.alloc(4);
    api.fgPid(hwnd, pidBuf);
    const pid = pidBuf.readUInt32LE(0);
    if (pid === process.pid) return "Callz";
    const h = api.open(0x1000, 0, pid);
    if (!h) return "pid " + pid + " (sem acesso)";
    try {
      const nb = Buffer.alloc(1040), ns = Buffer.alloc(4);
      ns.writeUInt32LE(520);
      const name = api.exe(h, 0, nb, ns) ? nb.toString("utf16le", 0, ns.readUInt32LE(0) * 2).split("\\").pop() : "pid " + pid;
      const elev = winElevated(api, h);
      return name + (elev === null ? " (admin?)" : elev ? " (admin)" : "");
    } finally { api.close(h); }
  } catch (e) { return "? " + e.message; }
}

// Letters as on a QWERTY keyboard (ABNT2 included); punctuation varies by
// layout, so it goes from the physical position (scan code) to the key.
const WIN_VK = {
  ShiftLeft: 0xa0, ShiftRight: 0xa1, ControlLeft: 0xa2, ControlRight: 0xa3, AltLeft: 0xa4, AltRight: 0xa5,
  MetaLeft: 0x5b, MetaRight: 0x5c, ContextMenu: 0x5d, Space: 0x20, Tab: 0x09, CapsLock: 0x14, Enter: 0x0d,
  NumpadEnter: 0x0d, Backspace: 0x08, Escape: 0x1b, Insert: 0x2d, Delete: 0x2e, Home: 0x24, End: 0x23,
  PageUp: 0x21, PageDown: 0x22, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  NumpadMultiply: 0x6a, NumpadAdd: 0x6b, NumpadSubtract: 0x6d, NumpadDecimal: 0x6e, NumpadDivide: 0x6f,
  NumLock: 0x90, ScrollLock: 0x91, Pause: 0x13, PrintScreen: 0x2c, Mouse3: 0x05, Mouse4: 0x06,
};
const WIN_SC = {
  Backquote: 0x29, Minus: 0x0c, Equal: 0x0d, BracketLeft: 0x1a, BracketRight: 0x1b, Backslash: 0x2b,
  Semicolon: 0x27, Quote: 0x28, Comma: 0x33, Period: 0x34, Slash: 0x35, IntlBackslash: 0x56, IntlRo: 0x73,
};
function winVk(code, api) {
  if (WIN_VK[code]) return WIN_VK[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1].charCodeAt(0);
  if ((m = /^Digit([0-9])$/.exec(code))) return 0x30 + Number(m[1]);
  if ((m = /^Numpad([0-9])$/.exec(code))) return 0x60 + Number(m[1]);
  if ((m = /^F([1-9]|1[0-9]|2[0-4])$/.exec(code))) return 0x6f + Number(m[1]);
  const sc = WIN_SC[code];
  const vk = sc ? api.map(sc, 3) : 0; // MAPVK_VSC_TO_VK_EX
  return vk > 0 && vk < 0xff ? vk : 0;
}
// Second source: raw keyboard input sent to our window even in the
// background. A key counts as held while either source says so; raw input
// alone expires without key repeats, so a lost key-up never leaves the mic open.
function winRawStart(api) {
  if (winKeys.rawOn || !win || !api.register) return;
  try {
    const hwnd = Number(win.getNativeWindowHandle().readBigUInt64LE(0));
    // 0x100 = RIDEV_INPUTSINK: also while another window is in front.
    const kb = api.register({ page: 1, usage: 6, flags: 0x100, target: hwnd }, 1, api.rawSize);
    const ms = api.register({ page: 1, usage: 2, flags: 0x100, target: hwnd }, 1, api.rawSize);
    pttLog(`raw input: teclado ${kb ? "ok" : "falhou"}, mouse ${ms ? "ok" : "falhou"}`);
    if (!kb && !ms) return;
    const buf = Buffer.alloc(64);
    const size = Buffer.alloc(4);
    const set = (down) => {
      if (down !== winKeys.raw || down) winKeys.rawAt = Date.now();
      if (down !== winKeys.raw) { winKeys.raw = down; winKeys.rawSeen = true; }
    };
    win.hookWindowMessage(0x00ff, (_w, lp) => { // WM_INPUT
      if (!winKeys.vk) return;
      size.writeUInt32LE(buf.length);
      const n = api.rawData(Number(lp.readBigUInt64LE(0)), 0x10000003, buf, size, 24);
      if (n === 0xffffffff || n < 32) return;
      const type = buf.readUInt32LE(0);
      if (type === 0) { // mouse: side buttons 4 (back) and 5 (forward)
        const f = buf.readUInt16LE(28);
        if (!f) return;
        if (winKeys.vk === 0x05) { if (f & 0x40) set(true); else if (f & 0x80) set(false); }
        if (winKeys.vk === 0x06) { if (f & 0x100) set(true); else if (f & 0x200) set(false); }
        return;
      }
      if (type !== 1 || n < 40) return; // 1 = keyboard
      const make = buf.readUInt16LE(24), flags = buf.readUInt16LE(26);
      let vk = buf.readUInt16LE(30);
      const e0 = (flags & 2) !== 0;
      if (vk === 0x10) vk = make === 0x36 ? 0xa1 : 0xa0;
      else if (vk === 0x11) vk = e0 ? 0xa3 : 0xa2;
      else if (vk === 0x12) vk = e0 ? 0xa5 : 0xa4;
      if (vk !== winKeys.vk) return;
      set((flags & 1) === 0); // RI_KEY_BREAK = released
    });
    winKeys.rawOn = true;
  } catch (e) {
    pttLog("raw input erro: " + e.message);
  }
}

// Windows keeps a game run as administrator from being read by a normal app:
// the talk key then never arrives. Say so once per game, with the way out.
function winElevated(api, h) {
  const out = Buffer.alloc(8);
  if (!api.token(h, 0x0008, out)) return null; // TOKEN_QUERY
  const tok = Number(out.readBigUInt64LE(0));
  const v = Buffer.alloc(4), r = Buffer.alloc(4);
  const ok = api.tokenInfo(tok, 20, v, 4, r); // TokenElevation
  api.close(tok);
  return ok ? v.readUInt32LE(0) !== 0 : null;
}
function winSelfElevated(api) {
  if (winKeys.selfElev === undefined) winKeys.selfElev = !!winElevated(api, api.self());
  return winKeys.selfElev;
}
const WIN_ADMIN_SKIP = new Set(["taskmgr.exe", "mmc.exe", "regedit.exe", "consent.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "windowsterminal.exe", "opencall.exe", "callz.exe"]);
function winWatchElevated(api) {
  if (winSelfElevated(api)) return;
  const hwnd = api.fg();
  if (!hwnd || (win && hwnd === Number(win.getNativeWindowHandle().readBigUInt64LE(0)))) return;
  const pidBuf = Buffer.alloc(4);
  api.fgPid(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE(0);
  if (!pid || pid === process.pid) return;
  const h = api.open(0x1000, 0, pid); // PROCESS_QUERY_LIMITED_INFORMATION
  if (!h) return;
  let name = "";
  try {
    const nb = Buffer.alloc(1040), ns = Buffer.alloc(4);
    ns.writeUInt32LE(520);
    if (api.exe(h, 0, nb, ns)) name = nb.toString("utf16le", 0, ns.readUInt32LE(0) * 2).split("\\").pop();
    const elev = winElevated(api, h);
    // No access to the token at all also means it runs above us.
    if (elev === false || !name || WIN_ADMIN_SKIP.has(name.toLowerCase()) || winKeys.warned.has(name.toLowerCase())) return;
    winKeys.warned.add(name.toLowerCase());
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: `${name.replace(/\.exe$/i, "")} está rodando como administrador`,
      body: "O Windows não deixa o push-to-talk ouvir a tecla dentro dele. Clique aqui para reabrir o Callz como administrador.",
    });
    n.on("click", relaunchAsAdmin);
    n.show();
  } finally {
    api.close(h);
  }
}
function relaunchAsAdmin() {
  const api = winKeyApi();
  if (!api?.shell) return;
  app.releaseSingleInstanceLock();
  const r = api.shell(0, "runas", process.execPath, "", null, 1);
  if (Number(r) > 32) return quitApp();
  app.requestSingleInstanceLock(); // UAC refused: keep going as we were
}

function winPttSet(code) {
  clearInterval(winKeys.timer);
  clearInterval(winKeys.watch);
  winKeys.timer = winKeys.watch = null;
  winKeys.vk = 0;
  winKeys.raw = false;
  pttSend(false);
  if (!code) { pttLog("push-to-talk desligado"); return false; }
  const api = winKeyApi();
  const vk = api ? winVk(code, api) : 0;
  pttLog(`tecla ${code} -> vk 0x${vk.toString(16)}`);
  if (!vk) return false;
  winKeys.vk = vk;
  const mouse = vk === 0x05 || vk === 0x06;
  winRawStart(api);
  if (api.self) try { pttLog("Callz como administrador: " + (winSelfElevated(api) ? "sim" : "não") + ", versão " + app.getVersion()); } catch {}
  let was = false, asyncWas = false;
  winKeys.timer = setInterval(() => {
    // Keys repeat while held, so raw input alone expires without repeats;
    // mouse buttons do not repeat, so there it waits for the release.
    if (winKeys.raw && Date.now() - winKeys.rawAt > (mouse ? 30000 : 1100)) winKeys.raw = false;
    const a = (api.state(vk) & 0x8000) !== 0;
    const now = a || winKeys.raw;
    if (now !== was) {
      was = now;
      pttLog(`${now ? "APERTOU" : "soltou"} (estado: ${a ? "sim" : "não"}, raw: ${winKeys.raw ? "sim" : "não"}) em: ${pttForeground()}`);
    } else if (a !== asyncWas) {
      // only one of the two sources changed: worth knowing
      pttLog(`estado da tecla ${a ? "sim" : "não"}, raw ${winKeys.raw ? "sim" : "não"}`);
    }
    asyncWas = a;
    pttSend(now);
  }, 8);
  if (api.fg) winKeys.watch = setInterval(() => { if (upd.inCall) try { winWatchElevated(api); } catch {} }, 3000);
  return true;
}

// Linux: DOM key code -> kernel key code (linux/input-event-codes.h).
const EV_CODES = (() => {
  const m = {
    Escape: 1, Minus: 12, Equal: 13, Backspace: 14, Tab: 15, BracketLeft: 26, BracketRight: 27, Enter: 28,
    ControlLeft: 29, Semicolon: 39, Quote: 40, Backquote: 41, ShiftLeft: 42, Backslash: 43, Comma: 51,
    Period: 52, Slash: 53, ShiftRight: 54, NumpadMultiply: 55, AltLeft: 56, Space: 57, CapsLock: 58,
    NumLock: 69, ScrollLock: 70, NumpadSubtract: 74, NumpadAdd: 78, NumpadDecimal: 83, IntlBackslash: 86,
    F11: 87, F12: 88, IntlRo: 89, NumpadEnter: 96, ControlRight: 97, NumpadDivide: 98, PrintScreen: 99,
    AltRight: 100, Home: 102, ArrowUp: 103, PageUp: 104, ArrowLeft: 105, ArrowRight: 106, End: 107,
    ArrowDown: 108, PageDown: 109, Insert: 110, Delete: 111, Pause: 119, MetaLeft: 125, MetaRight: 126,
    ContextMenu: 127, Mouse3: 0x113, Mouse4: 0x114, // BTN_SIDE, BTN_EXTRA
    Numpad7: 71, Numpad8: 72, Numpad9: 73, Numpad4: 75, Numpad5: 76, Numpad6: 77, Numpad1: 79, Numpad2: 80,
    Numpad3: 81, Numpad0: 82,
  };
  "1234567890".split("").forEach((d, i) => { m["Digit" + d] = 2 + i; });
  const rows = [["QWERTYUIOP", 16], ["ASDFGHJKL", 30], ["ZXCVBNM", 44]];
  for (const [keys, first] of rows) keys.split("").forEach((k, i) => { m["Key" + k] = first + i; });
  for (let i = 1; i <= 10; i++) m["F" + i] = 58 + i;
  for (let i = 13; i <= 24; i++) m["F" + i] = 170 + i;
  return m;
})();
const evdev = { proc: null };
function evdevReadable() {
  try {
    return fs.readdirSync("/dev/input").some((n) => {
      if (!/^event\d+$/.test(n)) return false;
      try { fs.accessSync("/dev/input/" + n, fs.constants.R_OK); return true; } catch { return false; }
    });
  } catch { return false; }
}
function evdevStop() {
  try { evdev.proc?.kill(); } catch {}
  evdev.proc = null;
}
function evdevStart(code) {
  evdevStop();
  const n = EV_CODES[code];
  if (!n || !evdevReadable()) return false;
  const { spawn } = require("child_process");
  const proc = spawn(process.execPath, [path.join(__dirname, "ptt-evdev.js"), String(n)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", UV_THREADPOOL_SIZE: "128" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  evdev.proc = proc;
  let buf = "";
  proc.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (line === "1" || line === "0") pttSend(line === "1");
    }
  });
  proc.on("exit", () => { if (evdev.proc === proc) { evdev.proc = null; pttSend(false); } });
  return true;
}

function pttSet(code) {
  if (IS_WIN) return winPttSet(code);
  ptt.key = ptt.mouse = null;
  evdevStop();
  pttSend(false);
  if (!code) return false;
  // Wayland: only reading the devices hears keys typed into other windows.
  if (WAYLAND && evdevStart(code)) return true;
  if (!pttHook()) return false;
  const m = /^Mouse([34])$/.exec(code);
  if (m) ptt.mouse = Number(m[1]) + 1;
  else ptt.key = domCodeToHook(code, ptt.K);
  // Under Wayland the hook hears only windows of older (X11) apps: say it is
  // not system-wide, so the page explains how to allow reading the keyboard.
  return (ptt.key != null || ptt.mouse != null) && !WAYLAND;
}

function setupIpc() {
  // Only the OpenCall page itself may talk to the app.
  const ours = (e) => e.sender === win?.webContents && sameOrigin(e.senderFrame?.url || e.sender.getURL());
  ipcMain.on("app:version", (e) => { e.returnValue = app.getVersion(); });
  ipcMain.on("upd:hello", (e) => { if (ours(e)) sendUpd({}); });
  // The page tells which key talks (null = voice detection); answers whether
  // it works outside the app too.
  ipcMain.on("tray:talking", (e, on) => { if (ours(e)) setTrayTalking(!!on); });
  ipcMain.on("tray:state", (e, o) => { if (ours(e)) setTrayState(o || {}); });
  ipcMain.handle("ptt:set", (e, code) => (ours(e) ? pttSet(typeof code === "string" ? code : null) : false));
  ipcMain.on("upd:check", (e) => { if (ours(e) && autoUpdater && app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); else if (ours(e)) sendUpd({ state: "none" }); });
  ipcMain.on("upd:install", (e) => {
    if (!ours(e) || upd.state !== "ready") return;
    quitting = true;
    autoUpdater.quitAndInstall(true, true);
  });
  ipcMain.on("call:state", (e, inCall) => {
    if (!ours(e)) return;
    upd.inCall = !!inCall;
    if (!upd.inCall) { setTimeout(installIfIdle, 3000); linuxAudio?.stop(); }
  });
  // Linux: the page asks for the computer's sound right after picking the screen.
  ipcMain.handle("sysaudio:start", (e) => (ours(e) && linuxAudio && shareAudio.wanted ? linuxAudio.start() : null));
  ipcMain.on("app:quit", (e) => { if (ours(e)) quitApp(); });
  ipcMain.on("autostart:get", (e) => { e.returnValue = ours(e) ? getAutostart() : false; });
  ipcMain.handle("autostart:set", (e, on) => (ours(e) ? setAutostart(!!on) : false));
  ipcMain.on("sysaudio:stop", (e) => { if (ours(e)) linuxAudio?.stop(); });
}

// ---------- computer sound on Linux ----------
const linuxAudio = IS_LINUX ? require("./linux-audio") : null;
const shareAudio = { wanted: false };
linuxAudio?.setOwnPids(() => new Set([process.pid, ...app.getAppMetrics().map((m) => m.pid)]));

// The tray headset turns green while you talk; in a call it also shows a red
// mic badge when the mic is off, turns grey and crossed out when the sound is
// off, and gets a screen badge while you stream.
const trayState = { talk: false, inCall: false, mic: true, deaf: false, live: false, shown: "" };
function updateTray() {
  if (!tray) return;
  const t = trayState;
  const m = !t.inCall ? "ok" : t.deaf ? "deaf" : t.mic ? "ok" : "mic";
  const name = `tray-${t.talk && m === "ok" ? "talk" : "idle"}-${m}${t.inCall && t.live ? "-live" : ""}`;
  if (name === t.shown) return;
  t.shown = name;
  tray.setImage(icon(`tray/${name}.png`));
  const what = !t.inCall ? "" : [t.deaf ? "som desligado" : !t.mic ? "microfone desligado" : "", t.live ? "transmitindo" : ""].filter(Boolean).join(" · ");
  tray.setToolTip("Callz" + (what ? " — " + what : ""));
}
function setTrayTalking(on) { trayState.talk = on; updateTray(); }
function setTrayState(o) {
  Object.assign(trayState, { inCall: !!o.inCall, mic: !!o.mic, deaf: !!o.deaf, live: !!o.live });
  updateTray();
}

function createTray() {
  try {
    tray = new Tray(icon("tray/tray-idle-ok.png"));
  } catch {
    return; // no tray on this desktop
  }
  tray.setToolTip("Callz");
  trayState.shown = "tray-idle-ok";
  updateTray();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir Callz", click: showMain },
    { label: "Ligar/desligar microfone", click: toggleMic },
    ...(IS_WIN ? [
      { label: "Reabrir como administrador", click: relaunchAsAdmin },
      { label: "Registro do push-to-talk", click: () => { pttLog("registro aberto"); shell.openPath(PTT_LOG()); } },
    ] : []),
    { type: "separator" },
    { label: "Fechar aplicativo", click: quitApp },
  ]));
  tray.on("click", showMain);
}

function toggleMic() {
  win?.webContents.executeJavaScript("typeof toggleMic === 'function' && S && S.room ? (toggleMic(), true) : false").catch(() => {});
}

function setupPermissions() {
  const allowed = new Set(["media", "display-capture", "fullscreen", "notifications", "clipboard-sanitized-write", "speaker-selection"]);
  const fromUs = (wc, origin) => sameOrigin(origin || wc?.getURL() || "");
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed.has(perm) && fromUs(wc, details?.requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && fromUs(wc, origin));

  // getDisplayMedia() from the page lands here instead of Chromium's picker.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      shareAudio.wanted = false;
      if (WAYLAND) {
        // The system portal shows its own picker and returns only the chosen source;
        // the sound follows the page's own "send the computer's sound" choice.
        const [source] = await desktopCapturer.getSources({ types: ["screen", "window"] });
        shareAudio.wanted = !!(source && request.audioRequested && await linuxAudio?.isAvailable());
        return source ? callback({ video: source }) : callback({});
      }
      const sources = await desktopCapturer.getSources({
        types: ["screen", "window"],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      });
      const audioOffer = request.audioRequested && (IS_WIN || !!(await linuxAudio?.isAvailable()));
      const choice = await pickSource(sources, audioOffer);
      if (!choice) return callback({});
      const source = sources.find((s) => s.id === choice.id);
      if (!source) return callback({});
      // Chromium's "loopback" exists only on Windows; Linux gets it from linux-audio.js.
      shareAudio.wanted = IS_LINUX && !!choice.audio;
      callback({ video: source, ...(IS_WIN && choice.audio ? { audio: "loopback" } : {}) });
    } catch (e) {
      console.error("display media:", e);
      callback({});
    }
  }, { useSystemPicker: false });
}

// Games that usually run in exclusive fullscreen: there Windows can't capture the
// window (it leaves the screen when you switch apps, so Chromium doesn't list it)
// and, while anything records the screen, the game's mouse cursor disappears.
const FULLSCREEN_GAMES = {
  "cs2.exe": "Counter-Strike 2",
  "valorant-win64-shipping.exe": "VALORANT",
  "fortniteclient-win64-shipping.exe": "Fortnite",
  "r5apex.exe": "Apex Legends",
  "r5apex_dx12.exe": "Apex Legends",
  "cod.exe": "Call of Duty",
  "gta5.exe": "GTA V",
  "gta5_enhanced.exe": "GTA V",
  "rocketleague.exe": "Rocket League",
  "leagueoflegends.exe": "League of Legends",
  "overwatch.exe": "Overwatch 2",
  "dota2.exe": "Dota 2",
};
function runningGames() {
  if (!IS_WIN) return Promise.resolve([]);
  return new Promise((resolve) => {
    require("child_process").execFile("tasklist", ["/FO", "CSV", "/NH"], { windowsHide: true, timeout: 4000 }, (err, out) => {
      if (err) return resolve([]);
      const names = new Set(String(out).split(/\r?\n/).map((l) => (l.split('","')[0] || "").replace(/^"/, "").toLowerCase()));
      resolve([...new Set(Object.keys(FULLSCREEN_GAMES).filter((k) => names.has(k)).map((k) => FULLSCREEN_GAMES[k]))]);
    });
  });
}

// Small modal window listing screens and windows with thumbnails.
function pickSource(sources, audioRequested) {
  return new Promise((resolve) => {
    const picker = new BrowserWindow({
      parent: win,
      modal: true,
      width: 760,
      height: 560,
      resizable: true,
      minimizable: false,
      maximizable: false,
      title: "Escolha o que transmitir",
      backgroundColor: "#2b2d31",
      autoHideMenuBar: true,
      show: false,
      webPreferences: { preload: path.join(__dirname, "picker-preload.js"), contextIsolation: true, sandbox: true },
    });
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      ipcMain.removeHandler("picker:sources");
      ipcMain.removeHandler("picker:refresh");
      ipcMain.removeAllListeners("picker:choose");
      if (!picker.isDestroyed()) picker.destroy();
      resolve(v);
    };
    const describe = async () => ({
      audio: !!audioRequested,
      games: await runningGames(),
      sources: sources.map((s) => ({
        id: s.id,
        // Chromium names screens in English ("Entire screen", "Screen 1").
        name: s.id.startsWith("screen:")
          ? (sources.filter((x) => x.id.startsWith("screen:")).length > 1 ? "Tela " + (sources.filter((x) => x.id.startsWith("screen:")).indexOf(s) + 1) : "Tela inteira")
          : s.name,
        screen: s.id.startsWith("screen:"),
        thumb: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
        icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
      })),
    });
    ipcMain.handle("picker:sources", describe);
    // The list refreshes while the picker is open (a game that comes back to the screen shows up).
    ipcMain.handle("picker:refresh", async () => {
      try {
        const fresh = await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
        sources.splice(0, sources.length, ...fresh);
      } catch {}
      return describe();
    });
    ipcMain.on("picker:choose", (_e, v) => finish(v));
    picker.on("closed", () => finish(null));
    picker.once("ready-to-show", () => picker.show());
    picker.loadFile(path.join(__dirname, "picker.html"));
  });
}

app.whenReady().then(() => {
  migrateAutostart();
  linuxAudio?.unloadStale(); // left over if the app crashed mid-live
  setupPermissions();
  setupIpc();
  createWindow();
  setupUpdater();
  createTray();
  if (IS_WIN) app.setUserTasks([{ program: process.execPath, arguments: QUIT_ARG, iconPath: process.execPath, iconIndex: 0, title: "Fechar aplicativo", description: "Fecha o Callz de vez" }]);
  // Global mute shortcut (not available on Wayland, where apps can't grab keys).
  try { globalShortcut.register("CommandOrControl+Shift+M", toggleMic); } catch {}
});

app.on("before-quit", () => { quitting = true; });
app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  try { ptt.hook?.stop(); } catch {}
  evdevStop();
  linuxAudio?.stop();
});
app.on("window-all-closed", () => app.quit());
