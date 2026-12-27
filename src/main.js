// CoolBar: takes the taskbar away, puts the notch at the bottom of every screen, and gives the desktop folders their paper look.
const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, nativeImage, screen, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const STRIP = 48; // the bottom of the screen that belongs to the notch; other windows stay above it
const TALL = 580; // the notch window itself, with room for an open panel
const HELPER = process.env.COOLBAR_HELPER || (app.isPackaged ? path.join(process.resourcesPath, "helper.exe") : path.join(__dirname, "helper.exe")); // tests put a stand-in here
if (!app.requestSingleInstanceLock()) app.exit();
if (process.env.COOLBAR_DATA) app.setPath("userData", process.env.COOLBAR_DATA);
const data = (...names) => path.join(app.getPath("userData"), ...names);
const SHELF = data("Files");
fs.mkdirSync(SHELF, { recursive: true });

// Problems only: never notes, copied text or window titles.
function log(text) {
  const line = `${new Date().toISOString()} ${text}\n`;
  const file = data("log.txt");
  try { if (fs.existsSync(file) && fs.statSync(file).size > 2e5) fs.rmSync(file); fs.appendFileSync(file, line); } catch {}
}
process.on("uncaughtException", (error) => log(`main: ${error.stack}`));
process.on("unhandledRejection", (error) => log(`main: ${error?.stack || error}`));

let state = {};
try { state = JSON.parse(fs.readFileSync(data("state.json"), "utf8")); } catch (error) { if (error.code !== "ENOENT") log(`state: ${error.message}`); }
function writeState() {
  // Written whole, then swapped in, so a power cut cannot leave half a file.
  try { fs.writeFileSync(data("state.new"), JSON.stringify(state)); fs.renameSync(data("state.new"), data("state.json")); } catch (error) { log(`state: ${error.message}`); }
}

/* Helper */
let helper, quitting = false, restarts = 0, crashes = 0, ready = false;
const last = {}; // the newest message of each kind, for a page that loads later
function startHelper() {
  helper = spawn(HELPER, [String(process.pid)], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  let rest = "";
  helper.stdout.setEncoding("utf8");
  helper.stdout.on("data", (chunk) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop();
    for (const line of lines) try { heard(JSON.parse(line)); } catch (error) { log(`helper said something odd: ${error.message}`); }
  });
  helper.stdin.on("error", () => {});
  helper.on("error", (error) => log(`helper: ${error.message}`));
  helper.on("exit", (code) => {
    if (quitting) return app.exit();
    log(`helper stopped (${code})`);
    if (restarts++ < 5) setTimeout(() => { startHelper(); takeOver(); }, 1000);
  });
}
// Tabs and line ends separate commands, so none may come in from outside.
const tell = (...parts) => helper?.stdin.writable && helper.stdin.write(parts.map((p) => String(p).replace(/[\t\r\n]/g, " ")).join("\t") + "\n");
let known = new Set(), snipUntil = 0;
function heard(message) {
  if (message.type === "error") return log(`helper ${message.what}: ${message.text}`);
  if (message.type === "note") { settle(1000); return log(message.text); }
  if (message.type === "clipboard") return copied(message.secret);
  if (message.type === "windows") {
    message.list.forEach((w) => known.add(w.key));
    // A film or a game that fills the screen gets all of it.
    if (peeking) return void (last.windows = message);
    const at = message.full && { x: message.full[0], y: message.full[1] };
    const filled = at ? screen.getDisplayNearestPoint(process.platform === "win32" ? screen.screenToDipPoint(at) : at).id : 0;
    for (const [id, bar] of screens) if (bar.isVisible() === (id === filled)) id === filled ? bar.hide() : bar.showInactive();
  }
  if (message.type === "folders") onDesk = new Set(message.list.map((f) => f.path));
  if (message.type === "shortcuts") links = new Set(message.list.map((f) => f.path));
  if (message.type === "apps") message.list.forEach((a) => known.add(a.id).add(a.key));
  if (message.type !== "icon") last[message.type] = message;
  toBars(message);
}
async function copied(secret, again = true) {
  if (secret) return;
  try {
    const text = await clipboard.readText();
    if (text.trim()) return toBars({ type: "copied", text: text.slice(0, 5000) });
    if (Date.now() > snipUntil || state.parts?.shelf === false) return;
    const item = (await clipboard.read()).find((entry) => entry.types.includes("image/png"));
    if (!item) return;
    snipUntil = 0;
    const picture = await item.getType("image/png");
    const name = free(`Snip ${new Date().toTimeString().slice(0, 8).replaceAll(":", "-")}.png`);
    await fs.promises.writeFile(path.join(SHELF, name), Buffer.from(await picture.arrayBuffer()));
    toBars({ type: "snipped", name });
  } catch (error) {
    // Another program can hold the clipboard for a moment.
    if (again) setTimeout(() => copied(secret, false), 250); else log(`clipboard: ${error.message}`);
  }
}

/* Windows */
const screens = new Map(); // display id → its notch
let settings, welcome;
const send = (win, channel, ...args) => { if (win && !win.isDestroyed()) win.webContents.send(channel, ...args); };
const toBars = (message, except) => { for (const win of [...screens.values(), settings]) if (win && !win.isDestroyed() && win.webContents !== except) send(win, "heard", message); };
const barOf = (page) => [...screens.values()].find((bar) => !bar.isDestroyed() && bar.webContents === page);
function page(file, options) {
  const win = new BrowserWindow({
    frame: false, show: false, title: "CoolBar", ...options,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault()); // a dropped file must not replace the page
  win.webContents.on("console-message", (event) => { if (event.level === "error") log(`${file}: ${event.message}`); });
  win.webContents.on("render-process-gone", (event, details) => { log(`${file}: ${details.reason}`); if (quitting) return; if (crashes++ < 5) win.reload(); else app.quit(); }); // no notch means the taskbar must come back
  win.loadFile(path.join(__dirname, file));
  return win;
}

/* The folders and app shortcuts on the desktop */
let onDesk = new Set(), links = new Set(), looking;
const lookSoon = () => { clearTimeout(looking); looking = setTimeout(() => { tell("folders"); tell("shortcuts"); }, 400); };
function watchDesk() {
  try { fs.watch(app.getPath("desktop"), lookSoon).on("error", (error) => log(`desktop: ${error.message}`)); } catch (error) { log(`desktop: ${error.message}`); }
}
const ICONS = path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "CoolBar", "icons");
// A Windows icon file: a small table, then the same picture in each size.
function icoOf(pictures) {
  const parts = Object.entries(pictures).map(([size, url]) => ({ size: Number(size), png: Buffer.from(String(url).split(",")[1] || "", "base64") }));
  if (!parts.length || parts.some(({ size, png }) => !(size >= 16 && size <= 256) || png.readUInt32BE(0) !== 0x89504e47)) throw new Error("bad picture");
  const head = Buffer.alloc(6 + parts.length * 16);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(parts.length, 4);
  let at = head.length;
  parts.forEach(({ size, png }, i) => {
    const row = 6 + i * 16;
    head[row] = head[row + 1] = size % 256; // 0 stands for 256
    head.writeUInt16LE(1, row + 4); head.writeUInt16LE(32, row + 6); head.writeUInt32LE(png.length, row + 8); head.writeUInt32LE(at, row + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...parts.map((p) => p.png)]);
}

// The window is always tall, so opening a panel never makes it jump. Closed, everything above the strip lets the mouse through.
const area = ({ x, y, width, height }) => { const tall = Math.min(TALL, height); return { x, y: y + height - tall, width, height: tall }; };
function openBar(display) {
  const bar = page("bar.html", {
    ...area(display.bounds), alwaysOnTop: true, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, roundedCorners: false, ...(process.platform === "win32" && { type: "toolbar" }),
  });
  bar.on("move", () => settle(250));
  bar.setAlwaysOnTop(true, "pop-up-menu");
  bar.webContents.once("did-finish-load", () => { place(bar, area(display.bounds)); if (!peeking) bar.showInactive(); ready = true; takeOver(); }); // "ready-to-show" never comes for a transparent window
  bar.on("blur", () => send(bar, "heard", { type: "away" }));
  return bar;
}
function openSettings(from) {
  if (settings) return settings.show();
  const { x, y, width, height } = screen.getDisplayMatching(from.getBounds()).workArea, w = Math.min(840, width), h = Math.min(600, height);
  settings = page("settings.html", { x: Math.round(x + (width - w) / 2), y: Math.round(y + (height - h) / 2), width: w, height: h, minWidth: 560, minHeight: 360, fullscreenable: false, backgroundColor: "#10141d", title: "CoolBar settings" });
  settings.webContents.once("did-finish-load", () => { settings?.show(); toBars({ type: "settings", open: true }); });
  settings.on("closed", () => { settings = null; toBars({ type: "settings", open: false }); });
}
function catchMouse() {
  const { x, y } = screen.getCursorScreenPoint();
  for (const bar of screens.values()) {
    if (bar.isDestroyed()) continue;
    const b = bar.getBounds(), bottom = b.y + b.height;
    const on = !!bar.open || (x >= b.x && x < b.x + b.width && y >= bottom - STRIP && y < bottom);
    if (bar.catches !== on) bar.setIgnoreMouseEvents(!(bar.catches = on));
  }
}
// The Windows taskbar comes back for a moment in the place of the notch, for the small icons that live there.
let peeking;
function peek() {
  clearTimeout(peeking);
  tell("peek", 1);
  for (const bar of screens.values()) bar.hide();
  peeking = setTimeout(() => { peeking = 0; tell("peek", 0); for (const bar of screens.values()) bar.showInactive(); }, 15000);
}
// Between screens of different scale the first move can come out in the wrong size, so it is checked once.
function place(win, bounds) {
  let i = 0;
  for (; i < 2 && !win.isDestroyed() && ["x", "y", "width", "height"].some((k) => win.getBounds()[k] !== bounds[k]); i++) win.setBounds(bounds);
  return i > 0;
}
// When room for the notch is set aside, Windows pushes every window out of it, the notch too. It goes back,
// but not for ever: after 10 times in a minute something else wants it there.
let settling, pushed = 0, calm = 0;
function settle(wait) {
  clearTimeout(settling);
  settling = setTimeout(() => {
    if (Date.now() - calm > 60000) { calm = Date.now(); pushed = 0; }
    if (quitting || pushed > 10) return;
    let moved = false;
    for (const { id, bounds } of screen.getAllDisplays()) {
      const bar = screens.get(id);
      if (bar && place(bar, area(bounds))) moved = true;
    }
    if (moved && pushed++ === 0) log("Windows moved the notch, put back");
  }, wait);
}
function takeOver() {
  if (!ready) return; // Windows keeps its taskbar until the notch is there to replace it
  tell("hide", STRIP);
  tell("refresh");
  tell("apps");
  tell("folders");
  tell("shortcuts");
  tell("arrows");
  tell("grid");
}
// One notch for each screen that is connected now.
function fit() {
  if (quitting) return;
  const displays = screen.getAllDisplays();
  log(`screens ${displays.map(({ bounds: b, scaleFactor }) => `${b.width}x${b.height} at ${b.x},${b.y} scale ${scaleFactor}`).join(" | ")}`);
  for (const [id, bar] of screens) if (!displays.some((d) => d.id === id)) { screens.delete(id); bar.destroy(); }
  for (const display of displays) {
    const bar = screens.get(display.id);
    if (bar) place(bar, area(display.bounds)); else screens.set(display.id, openBar(display));
  }
}
// Windows reports one change in many steps, so it is answered once, and never more than every 3 seconds.
let fitting, fitted = 0;
function changed() {
  clearTimeout(fitting);
  fitting = setTimeout(() => { fitted = Date.now(); fit(); }, Math.max(500, fitted + 3000 - Date.now()));
}

/* Files on the shelf */
function free(name) { // a name nothing on the shelf has yet
  const { name: base, ext } = path.parse(name);
  for (let n = 1; ; n++) { const full = n === 1 ? name : `${base} (${n})${ext}`; if (!fs.existsSync(path.join(SHELF, full))) return full; }
}
const PICTURE = /\.(png|jpe?g|gif|webp|bmp)$/i;
async function shelf() {
  const items = await Promise.all((await fs.promises.readdir(SHELF)).filter((name) => name !== "desktop.ini" && !name.endsWith(".copying")).map(async (name) => {
    const file = path.join(SHELF, name), info = await fs.promises.stat(file);
    let icon = "";
    if (PICTURE.test(name)) try { icon = (await nativeImage.createThumbnailFromPath(file, { width: 64, height: 64 })).toDataURL(); } catch {}
    if (!icon) try { icon = (await app.getFileIcon(file, { size: "normal" })).toDataURL(); } catch {}
    return { name, icon, folder: info.isDirectory(), size: info.size, time: info.birthtimeMs };
  }));
  return items.sort((a, b) => b.time - a.time);
}
const onShelf = (name) => { const file = path.join(SHELF, String(name)); if (path.dirname(file) !== SHELF || !fs.existsSync(file)) throw new Error("not on the shelf"); return file; };
async function stash(paths) {
  const failed = [];
  for (const from of paths) {
    if (path.dirname(from) === SHELF) continue; // dropped back where it came from
    const name = free(path.basename(from));
    const temp = path.join(SHELF, `${name}.copying`);
    try { await fs.promises.cp(from, temp, { recursive: true }); await fs.promises.rename(temp, path.join(SHELF, name)); }
    catch (error) { failed.push(path.basename(from)); log(`shelf: ${error.code}`); await fs.promises.rm(temp, { recursive: true, force: true }).catch(() => {}); }
  }
  return failed;
}



/* What the pages may ask for. Anything not listed does not exist for them. */

const REPO = "https://github.com/kedarisettisatwik/coolBar";
const LINKS = { updates: `${REPO}/releases/latest`, problem: `${REPO}/issues` };
const LOOKS = ["paper", "tile", "glass"];
const number = (n) => { if (!/^\d+$/.test(String(n))) throw new Error("bad window"); return String(n); };
const asked = {
  load() { return { state, startup: app.getLoginItemSettings().openAtLogin, version: app.getVersion(), last, first: barOf(this) === screens.values().next().value }; },
  save(next) { state = next; writeState(); toBars({ type: "state", state }, this); },
  grid: (on) => tell("grid", ...(on === undefined ? [] : [on ? 1 : 0])),
  dress(folder, hue, sign, pictures) {
    if (!onDesk.has(folder) || !Number.isInteger(hue) || hue < 0 || hue >= 360 || !/^[a-z0-9-]{1,30}$/.test(sign)) throw new Error("not allowed");
    // Each look has its own file: Windows remembers pictures by file name and would go on showing the old one.
    const file = path.join(ICONS, `${hue}-${sign}.ico`);
    fs.mkdirSync(ICONS, { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, icoOf(pictures));
    tell("dress", folder, file);
    lookSoon();
  },
  logo: (link) => { if (links.has(link)) tell("logo", link); },
  dressApp(link, look, id, pictures) {
    if (!links.has(link) || (look && (!LOOKS.includes(look) || !/^[0-9a-f]{12}$/.test(id)))) throw new Error("not allowed");
    if (!look) { tell("dressApp", link, ""); return lookSoon(); }
    const file = path.join(ICONS, `app-${look}-${id}.ico`);
    fs.mkdirSync(ICONS, { recursive: true });
    fs.writeFileSync(file, icoOf(pictures));
    tell("dressApp", link, file);
    lookSoon();
  },
  shareAsk: () => toBars({ type: "share" }), // the notch draws them, then asks for "shared"
  shared: () => tell("shared"),
  arrows: (on) => tell("arrows", on ? 1 : 0),
  undress: () => { tell("undress"); lookSoon(); },
  settings() { openSettings(barOf(this)); },
  // From the welcome window: nothing on this PC changes before this.
  begin({ paper, apps, small, startup }) {
    Object.assign(state, { welcomed: true, paper: !!paper, apps: apps ? "paper" : "original" });
    writeState();
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!startup });
    start();
    if (small) tell("small");
    welcome.destroy();
  },
  leave: () => app.quit(),
  link: (name) => { if (Object.hasOwn(LINKS, name)) shell.openExternal(LINKS[name]); },
  logs: () => shell.showItemInFolder(data("log.txt")),
  // From the settings window: only these.
  set({ parts, hours24, paper, apps }) {
    if (parts) for (const part of ["time", "copied", "shelf", "notes", "snap", "calc"]) if (part in parts) state.parts = { ...state.parts, [part]: !!parts[part] };
    if (hours24 !== undefined) state.hours24 = !!hours24;
    if (paper !== undefined) state.paper = !!paper;
    if (["original", ...LOOKS].includes(apps)) state.apps = apps;
    writeState(); toBars({ type: "state", state });
  },
  forget(text) { toBars({ type: "forget", text }, this); },
  room(open) { barOf(this).open = !!open; catchMouse(); },
  shelf,
  stash,
  unstash: (name) => shell.trashItem(onShelf(name)), // to the Recycle Bin, so a slip can be undone
  openFile: (name) => shell.openPath(onShelf(name)),
  copy: (text) => clipboard.writeText(String(text)),
  icon: (key) => { if (known.has(key) || state.pinned?.some((p) => p.key === key || p.id === key)) tell("icon", key); },
  launch: (id) => { if (known.has(id) || state.pinned?.some((p) => p.id === id)) tell("launch", id); },
  activate: (id) => tell("activate", number(id)),
  minimise: (id) => tell("minimise", number(id)),
  close: (id) => tell("close", number(id)),
  snip: () => { snipUntil = Date.now() + 120000; tell("snip"); },
  notifications: () => tell("notifications"),
  quick: () => tell("quick"),
  peek,
  wifi: () => shell.openExternal("ms-availablenetworks:"),
  startup: (on) => { app.setLoginItemSettings({ openAtLogin: !!on }); return app.getLoginItemSettings().openAtLogin; },
  power: (what) => { if (["lock", "sleep", "restart", "shutdown"].includes(what)) tell(what); },
  quit: () => app.quit(),
};
ipcMain.handle("ask", (event, name, ...args) => {
  if ((!barOf(event.sender) && event.sender !== settings?.webContents && !(event.sender === welcome?.webContents && ["load", "begin", "leave"].includes(name))) || !Object.hasOwn(asked, name)) throw new Error("not allowed");
  return asked[name].apply(event.sender, args);
});
// Windows runs its own drag from here on, so the file can be dropped into any app.
ipcMain.on("drag", async (event, name) => {
  try {
    const file = onShelf(name);
    let icon = await app.getFileIcon(file, { size: "large" }).catch(() => null);
    if (!icon || icon.isEmpty()) icon = nativeImage.createFromPath(path.join(__dirname, "file.png"));
    event.sender.startDrag({ file, icon });
  } catch (error) { log(`drag: ${error.message}`); }
});

function start() {
  log(`start ${app.getVersion()} on ${process.getSystemVersion()}, scale ${screen.getPrimaryDisplay().scaleFactor}`);
  startHelper();
  fit();
  watchDesk();
  setInterval(catchMouse, 50);
  // Not "workArea": keeping room for the notch changes that itself, and answering it would go round for ever.
  screen.on("display-metrics-changed", (event, display, what) => { if (what.some((name) => name !== "workArea")) changed(); });
  screen.on("display-added", changed);
  screen.on("display-removed", changed);
  globalShortcut.register("Control+Alt+Q", () => app.quit()); // always a way out
}
app.whenReady().then(() => {
  if (state.welcomed) return start();
  welcome = page("welcome.html", { width: 760, height: 560, resizable: false, maximizable: false, fullscreenable: false, center: true, backgroundColor: "#10141d", title: "Welcome to CoolBar" });
  welcome.webContents.once("did-finish-load", () => welcome.show());
  welcome.on("closed", () => { if (!state.welcomed) app.quit(); });
});
// The icon was clicked again while CoolBar runs: show the settings, so something is seen to happen.
app.on("second-instance", () => { if (welcome && !welcome.isDestroyed()) welcome.focus(); else if (screens.size) openSettings([...screens.values()][0]); });
app.on("window-all-closed", () => {}); // a screen may be on its way back
app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  if (!helper) return app.exit();
  helper.stdin.end(); // the helper puts Windows back, then its exit ends the app
  setTimeout(() => app.exit(), 4000);
});
