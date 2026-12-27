const { contextBridge, ipcRenderer, webUtils } = require("electron");
contextBridge.exposeInMainWorld("native", {
  ask: (name, ...args) => ipcRenderer.invoke("ask", name, ...args),
  drag: (name) => ipcRenderer.send("drag", name),
  pathOf: (file) => webUtils.getPathForFile(file),
  on: (channel, run) => { if (channel === "heard") ipcRenderer.on(channel, (event, ...args) => run(...args)); },
});
