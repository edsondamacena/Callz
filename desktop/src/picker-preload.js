"use strict";
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("picker", {
  sources: () => ipcRenderer.invoke("picker:sources"),
  refresh: () => ipcRenderer.invoke("picker:refresh"),
  choose: (choice) => ipcRenderer.send("picker:choose", choice),
});
