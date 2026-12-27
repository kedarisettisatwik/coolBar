// The wallpaper runs as a program of its own (CoolBar.exe --wallpaper). When Explorer restarts it destroys this window in a way
// that ends the whole process; so the bar never shares it, and starts it again. main.js tells it what to show.
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
app.setPath("userData", path.join(app.getPath("userData"), "Wallpaper cache"));
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion"); // a window behind the desktop icons counts as hidden otherwise, and its video would stop

let films = new Map(); // display id → window
const say = (message) => { if (process.connected) process.send(message); };
const idOf = (page) => [...films].find(([, win]) => !win.isDestroyed() && win.webContents === page)?.[0];
function show(list) {
  const old = [...films.values()];
  films = new Map(list.map((item) => {
    const win = new BrowserWindow({
      ...item.bounds, show: false, frame: false, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false, roundedCorners: false, thickFrame: false, enableLargerThanScreen: true, backgroundColor: "#000000", title: "CoolBar wallpaper",
      webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    win.item = item;
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    win.webContents.on("render-process-gone", () => app.exit(1)); // started again from the outside
    win.webContents.once("did-finish-load", () => { const h = win.getNativeWindowHandle(); say({ loaded: item.id, handle: String(h.length === 8 ? h.readBigUInt64LE() : h.readUInt32LE()) }); });
    win.loadFile(path.join(__dirname, "wall.html"));
    return [item.id, win];
  }));
  // The old one goes once the new one is up, so the desktop never blinks.
  setTimeout(() => old.forEach((win) => { if (!win.isDestroyed()) win.destroy(); }), 900);
}
ipcMain.handle("ask", (event, name) => {
  const id = idOf(event.sender);
  if (id === undefined) throw new Error("not allowed");
  if (name === "wall") return films.get(id).item;
  if (name === "wallFailed") say({ failed: true });
});
app.whenReady().then(() => {
  process.on("message", ({ list, up, play }) => {
    if (list) show(list);
    if (up !== undefined) films.get(up)?.showInactive();
    if (play) for (const [id, on] of play) { const win = films.get(id); if (win && !win.isDestroyed()) { win.item.play = on; win.webContents.send("heard", { type: "play", on }); } }
  });
  process.on("disconnect", () => app.exit());
  say({ ready: true });
});
app.on("window-all-closed", () => {});
