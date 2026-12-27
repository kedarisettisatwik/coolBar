// CoolBar: takes the taskbar away, puts the notch at the bottom of every screen, and gives the desktop folders their paper look.
const { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, nativeImage, powerMonitor, screen, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

if (process.argv.includes("--wallpaper")) return void require("./wallpaper.js");

const STRIP = 48; // the bottom of the screen that belongs to the notch; other windows stay above it
const TALL = 580; // the notch window itself, with room for an open panel
const HELPER = process.env.COOLBAR_HELPER || (app.isPackaged ? path.join(process.resourcesPath, "helper.exe") : path.join(__dirname, "helper.exe")); // tests put a stand-in here
if (!app.requestSingleInstanceLock()) app.exit();
if (process.env.COOLBAR_DATA) app.setPath("userData", process.env.COOLBAR_DATA);
const data = (...names) => path.join(app.getPath("userData"), ...names);
const SHELF = data("Files"), WALLS = data("Wallpapers");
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
const displayAt = ([x, y]) => screen.getDisplayNearestPoint(process.platform === "win32" ? screen.screenToDipPoint({ x, y }) : { x, y }).id;
const tell = (...parts) => helper?.stdin.writable && helper.stdin.write(parts.map((p) => String(p).replace(/[\t\r\n]/g, " ")).join("\t") + "\n");
let known = new Set(), snipUntil = 0;
function heard(message) {
  if (message.type === "error") return log(`helper ${message.what}: ${message.text}`);
  if (message.type === "note") { settle(1000); return log(message.text); }
  if (message.type === "clipboard") return copied(message.secret);
  if (message.type === "wall") return hung(message);
  if (message.type === "sensors" && saver !== !!message.saver) { saver = !!message.saver; rest(); tellWalls(); }
  if (message.type === "windows") {
    covered = new Set((message.covered || []).map(displayAt)); rest();
    message.list.forEach((w) => known.add(w.key));
    // A film or a game that fills the screen gets all of it.
    if (peeking) return void (last.windows = message);
    const filled = message.full ? displayAt(message.full) : 0;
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
  const now = JSON.stringify(displays.map(({ id, bounds, scaleFactor }) => [id, bounds, scaleFactor]));
  if (spread !== now) { spread = now; hang(); }
}
// Windows reports one change in many steps, so it is answered once, and never more than every 3 seconds.
let fitting, fitted = 0;
function changed() {
  clearTimeout(fitting);
  fitting = setTimeout(() => { fitted = Date.now(); fit(); }, Math.max(500, fitted + 3000 - Date.now()));
}

/* Wallpaper: a picture or video of the user's own. The Windows wallpaper stays as it is underneath. */
const FILMS = /\.mp4$/i, PHOTOS = /\.(jpe?g|png|webp|avif|gif|bmp)$/i;
const films = new Map(), thumbs = new Map(); // display id → its wallpaper; file → small picture
let show = null, showing = false; // the program that shows it, see wallpaper.js
let covered = new Set(), saver = false, away = false, wrong = "", before = "", spread = "", rehang, fell = [];
const wallFile = () => { const file = state.wall && path.join(WALLS, path.basename(state.wall)); return file && fs.existsSync(file) ? file : ""; };
// A video rests while nobody can see it: paused by hand, behind a full-size app, on the lock screen, or with Energy saver on.
const plays = (id) => !state.still && !saver && !away && !covered.has(id);
const rest = () => { const play = [...films].filter(([id, film]) => film.plays !== plays(id)).map(([id, film]) => [id, (film.plays = plays(id))]); if (play.length) toShow({ play }); };
const toShow = (message) => { if (show?.connected) show.send(message); };
function hang() {
  clearTimeout(rehang);
  if (quitting) return;
  const file = wallFile();
  films.clear();
  if (!file) { if (show) { const gone = show; show = null; gone.disconnect(); setTimeout(() => tell("unwall"), 700); } return; }
  if (!show) return startShow();
  if (!showing) return; // it asks when it is ready
  const list = screen.getAllDisplays().map(({ id, bounds }) => ({ id, bounds, src: pathToFileURL(file).href, video: FILMS.test(file), play: plays(id) }));
  for (const { id, play } of list) films.set(id, { plays: play });
  toShow({ list });
}
function startShow() {
  const mine = spawn(process.execPath, [...(app.isPackaged ? [] : [app.getAppPath(), ...(process.env.COOLBAR_SHOW || "").split(" ").filter(Boolean)]), "--wallpaper"], { stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true });
  show = mine; showing = false;
  mine.on("error", (error) => log(`wallpaper: ${error.message}`));
  mine.on("message", (message) => {
    if (show !== mine) return;
    if (message.ready) { showing = true; hang(); }
    if (message.failed) wallFailed();
    if (message.loaded !== undefined && films.has(message.loaded)) { films.get(message.loaded).handle = message.handle; put(message.loaded); }
  });
  mine.on("exit", (code) => {
    if (show !== mine) return;
    show = null; films.clear();
    if (quitting) return;
    log(`wallpaper stopped (${code})`);
    if (Date.now() - fell[0] > 600000) fell = [];
    fell.push(Date.now());
    if (fell.length <= 5) rehang = setTimeout(hang, 5000); // Explorer needs a moment to draw its desktop again
  });
}
function put(id) {
  const display = screen.getAllDisplays().find((d) => d.id === id);
  if (!display) return;
  const b = process.platform === "win32" ? screen.dipToScreenRect(null, display.bounds) : display.bounds;
  tell("wall", films.get(id).handle, Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2));
}
function hung({ id: handle, ok }) {
  const [id, film] = [...films].find(([, f]) => f.handle === String(handle)) || [];
  if (!film) return;
  if (!ok) { log("the wallpaper could not go behind the icons"); wrong = "Windows did not let CoolBar put it behind the icons on this PC"; state.wall = ""; writeState(); hang(); return tellWalls(); }
  if (film.up) return;
  film.up = true;
  log("wallpaper is up");
  toShow({ up: id }); // it was put in place unseen; showing can lift it, so it is put there once more
  setTimeout(() => { if (films.get(id) === film) put(id); }, 150);
}
function wallFailed() {
  const name = state.wall;
  if (!name) return;
  log("wallpaper: this file does not play");
  wrong = FILMS.test(name) ? `${name} can't play. Save it as an MP4 with H.264 and try again.` : `${name} can't be opened`;
  state.wall = before === name ? "" : before; writeState(); hang();
  thumbs.delete(name); fs.promises.rm(path.join(WALLS, name), { force: true }).catch(() => {}).then(tellWalls);
}
async function thumb(name) {
  if (!thumbs.has(name)) thumbs.set(name, (async () => {
    try {
      const file = path.join(process.env.APPDATA || "", "Microsoft/Windows/Themes/TranscodedWallpaper");
      const image = name ? await nativeImage.createThumbnailFromPath(path.join(WALLS, name), { width: 400, height: 225 }) : nativeImage.createFromBuffer(await fs.promises.readFile(file)).resize({ width: 400 });
      return image.isEmpty() ? "" : `data:image/jpeg;base64,${image.toJPEG(82).toString("base64")}`;
    } catch { return ""; }
  })());
  return thumbs.get(name);
}
async function tellWalls() {
  const names = (await fs.promises.readdir(WALLS).catch(() => [])).filter((name) => FILMS.test(name) || PHOTOS.test(name));
  const list = await Promise.all(["", ...names].map(async (name) => ({ id: name, name: name ? path.parse(name).name : "Windows wallpaper", video: FILMS.test(name), thumb: await thumb(name) })));
  send(settings, "heard", { type: "walls", list, now: wallFile() && state.wall, still: !!state.still, saver, wrong });
}
function useWall(name) { before = state.wall || ""; state.wall = name; state.still = false; fell = []; writeState(); hang(); tellWalls(); }
async function addWall(from) {
  wrong = "";
  if (!from) {
    const { filePaths } = await dialog.showOpenDialog(settings, { title: "Choose a wallpaper", properties: ["openFile"], filters: [{ name: "Pictures and MP4 videos", extensions: ["mp4", "jpg", "jpeg", "png", "webp", "avif", "gif", "bmp"] }] });
    if (!(from = filePaths[0])) return;
  }
  const label = path.basename(String(from));
  if (!FILMS.test(label) && !PHOTOS.test(label)) { wrong = `${label} is not a picture or an MP4 video`; return tellWalls(); }
  try {
    await fs.promises.mkdir(WALLS, { recursive: true });
    const name = free(label, WALLS);
    await fs.promises.copyFile(from, path.join(WALLS, name)); // a copy, so it stays when the original moves
    useWall(name);
  } catch (error) { log(`wallpaper: ${error.code}`); wrong = `${label} could not be copied`; tellWalls(); }
}

/* Files on the shelf */
function free(name, folder = SHELF) { // a name nothing there has yet
  const { name: base, ext } = path.parse(name);
  for (let n = 1; ; n++) { const full = n === 1 ? name : `${base} (${n})${ext}`; if (!fs.existsSync(path.join(folder, full))) return full; }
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
  set({ parts, hours24, paper, apps, bar }) {
    if (["pill", "row"].includes(bar)) state.bar = bar;
    if (parts) for (const part of ["time", "copied", "shelf", "notes", "snap", "calc"]) if (part in parts) state.parts = { ...state.parts, [part]: !!parts[part] };
    if (hours24 !== undefined) state.hours24 = !!hours24;
    if (paper !== undefined) state.paper = !!paper;
    if (["original", ...LOOKS].includes(apps)) state.apps = apps;
    writeState(); toBars({ type: "state", state });
  },
  walls: () => tellWalls(),
  addWall: (from) => addWall(from),
  useWall: (name) => { wrong = ""; useWall(name && path.basename(String(name))); },
  async dropWall(name) {
    const file = path.join(WALLS, path.basename(String(name)));
    if (state.wall === name) { state.wall = ""; writeState(); hang(); }
    thumbs.delete(name);
    await new Promise((done) => setTimeout(done, 300)); // the video lets go of its file first
    await shell.trashItem(file).catch((error) => log(`wallpaper: ${error.message}`));
    tellWalls();
  },
  playWall: () => { state.still = !state.still; writeState(); rest(); tellWalls(); },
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
  for (const [name, off] of [["lock-screen", true], ["suspend", true], ["unlock-screen", false], ["resume", false]]) powerMonitor.on(name, () => { away = off; rest(); });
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
  if (show) { show.removeAllListeners(); show.disconnect(); }
  if (!helper) return app.exit();
  helper.stdin.end(); // the helper puts Windows back, then its exit ends the app
  setTimeout(() => app.exit(), 4000);
});
