// CoolBar: an app with a small strip on the Windows taskbar. It also looks after the wallpaper, the folder icons and files from the phone.
const { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, Notification, powerMonitor, screen, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const createPhone = require("./phone.js");

if (process.argv.includes("--wallpaper")) return void require("./wallpaper.js");

const HELPER = process.env.COOLBAR_HELPER || (app.isPackaged ? path.join(process.resourcesPath, "helper.exe") : path.join(__dirname, "helper.exe")); // tests put a stand-in here
if (!app.requestSingleInstanceLock()) app.exit();
if (process.env.COOLBAR_DATA) app.setPath("userData", process.env.COOLBAR_DATA);
const data = (...names) => path.join(app.getPath("userData"), ...names);
const SHELF = data("Files"), WALLS = data("Wallpapers");
fs.mkdirSync(SHELF, { recursive: true });
for (const name of fs.readdirSync(SHELF)) if (name.endsWith(".copying")) fs.rmSync(path.join(SHELF, name), { recursive: true, force: true }); // half a file, from a crash
app.setAppUserModelId("io.github.kedarisettisatwik.coolbar");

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
let helper, quitting = false, restarts = 0, crashes = 0;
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
    if (restarts++ < 5) setTimeout(() => { startHelper(); greet(); }, 1000);
  });
}
// Tabs and line ends separate commands, so none may come in from outside.
const displayAt = ([x, y]) => screen.getDisplayNearestPoint(process.platform === "win32" ? screen.screenToDipPoint({ x, y }) : { x, y }).id;
const tell = (...parts) => helper?.stdin.writable && helper.stdin.write(parts.map((p) => String(p).replace(/[\t\r\n]/g, " ")).join("\t") + "\n");
let snipUntil = 0;
function heard(message) {
  if (message.type === "error") return log(`helper ${message.what}: ${message.text}`);
  if (message.type === "note") return log(message.text);
  if (message.type === "spot") { spot = message; return placeStrip(); }
  if (message.type === "clipboard") return copied(message.secret);
  if (message.type === "wall") return hung(message);
  if (message.type === "sensors" && saver !== !!message.saver) { saver = !!message.saver; rest(); tellWalls(); }
  if (message.type === "windows") {
    covered = new Set((message.covered || []).map(displayAt)); rest();
    full = message.full ? displayAt(message.full) : 0;
    return placeStrip();
  }
  if (message.type === "folders") onDesk = new Set(message.list.map((f) => f.path));
  if (message.type === "shortcuts") links = new Set(message.list.map((f) => f.path));
  last[message.type] = message;
  toAll(message);
}
let texts = []; // copied texts, forgotten when the app closes; pinned ones are in the state
const tellTexts = () => toAll({ type: "copied", list: texts });
function keep(text) { if (state.parts?.copied === false) return; texts = [text, ...texts.filter((t) => t !== text)].slice(0, 30); tellTexts(); }
async function copied(secret, again = true) {
  if (secret) return;
  try {
    const text = await clipboard.readText();
    if (text.trim()) return keep(text.slice(0, 20000).trim() === text.trim() ? text : text.slice(0, 20000));
    if (Date.now() > snipUntil || state.keepShots === false) return;
    const item = (await clipboard.read()).find((entry) => entry.types.includes("image/png"));
    if (!item) return;
    snipUntil = 0;
    const picture = await item.getType("image/png");
    const name = free(`Screenshot ${new Date().toTimeString().slice(0, 8).replaceAll(":", "-")}.png`);
    await fs.promises.writeFile(path.join(SHELF, name), Buffer.from(await picture.arrayBuffer()));
    tellShelf();
  } catch (error) {
    // Another program can hold the clipboard for a moment.
    if (again) setTimeout(() => copied(secret, false), 250); else log(`clipboard: ${error.message}`);
  }
}

/* Windows */
let strip, pop, win, welcome;
const alive = (w) => !!w && !w.isDestroyed();
const send = (w, channel, ...args) => { if (alive(w)) w.webContents.send(channel, ...args); };
const toAll = (message, except) => { for (const w of [strip, pop, win]) if (alive(w) && w.webContents !== except) send(w, "heard", message); };
function page(file, options) {
  const win = new BrowserWindow({
    frame: false, show: false, title: "CoolBar", ...options,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault()); // a dropped file must not replace the page
  win.webContents.on("console-message", (event) => { if (event.level === "error") log(`${file}: ${event.message}`); });
  win.webContents.on("render-process-gone", (event, details) => { log(`${file}: ${details.reason}`); if (quitting) return; if (crashes++ < 5) win.reload(); });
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

/* The strip: a small window over the free space of the taskbar. Windows lets no app put its own buttons inside. */
let leavingBar, spot = null, full = 0, wide = 48, room = 0, ready = false;
const toDip = ([l, t, r, b]) => { const box = { x: l, y: t, width: r - l, height: b - t }; return process.platform === "win32" ? screen.screenToDipRect(null, box) : box; };
// It can take the focus: Chromium throws away clicks on a window that cannot, whenever another program is in front.
function openStrip() {
  strip = page("strip.html", { x: 0, y: 0, width: 48, height: 48, alwaysOnTop: true, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, roundedCorners: false, ...(process.platform === "win32" && { type: "toolbar" }) });
  strip.setAlwaysOnTop(true, "pop-up-menu");
  strip.webContents.once("did-finish-load", () => { ready = true; placeStrip(); greet(); });
}
function placeStrip() {
  if (!ready || quitting || !alive(strip)) return;
  const bar = spot?.shown && toDip(spot.bar), on = bar && !(full && screen.getDisplayMatching(bar).id === full);
  if (alive(win)) win.setSkipTaskbar(!!spot?.shown); // without a strip the window has to be on the taskbar itself
  clearTimeout(leavingBar);
  if (!on) { leavingBar = setTimeout(() => { if (strip.isVisible()) { strip.hide(); closePop(); } }, 700); return; } // some windows fill the screen only for a moment
  const [left, right] = [spot.left, spot.right].map((x) => toDip([x, spot.bar[1], x + 1, spot.bar[3]]).x);
  if (room !== right - left) { room = right - left; send(strip, "heard", { type: "room", room: room - 8 }); } // it answers with its width
  const width = Math.min(wide, Math.round(bar.width));
  place(strip, { x: Math.round(room - 8 >= width ? left + 4 : right - width - 4), y: Math.round(bar.y), width, height: Math.round(bar.height) });
  if (!strip.isVisible()) strip.showInactive();
  tell("top", handleOf(strip));
}
// Between screens of different scale the first move can come out in the wrong size, so it is checked once.
function place(w, bounds) { for (let i = 0; i < 2 && ["x", "y", "width", "height"].some((k) => w.getBounds()[k] !== bounds[k]); i++) w.setBounds(bounds); }

/* What opens above the strip */
const SIZES = { time: [360, 348], copied: [420, 440], shelf: [420, 460], notes: [420, 420], calc: [340, 448], menu: [240, 138] };
let popped = "", dragged = 0, opened = 0, again = false, closing, left = 0; // left: when the app window stopped being in front
const handleOf = (w) => { const h = w.getNativeWindowHandle(); return h.length === 8 ? h.readBigUInt64LE() : h.readUInt32LE(); };
// Shown, and really in front: Windows may refuse that to a program it thinks nobody is using, so the helper makes sure.
function front(w) { w.show(); w.focus(); setTimeout(() => { if (alive(w) && w.isVisible()) tell("front", handleOf(w)); }, 60); }
function openPop(tab, x, drag) {
  clearTimeout(closing);
  if (!Object.hasOwn(SIZES, tab) || !alive(strip)) return;
  if (popped === tab && pop.isVisible()) return drag ? undefined : closePop();
  const s = strip.getBounds(), area = screen.getDisplayMatching(s).bounds, [width, height] = SIZES[tab];
  const at = { x: Math.round(Math.max(area.x + 12, Math.min(area.x + area.width - width - 12, s.x + Number(x) - width / 2))), y: s.y > area.y + area.height / 2 ? s.y - height - 10 : s.y + s.height + 10, width, height };
  popped = tab; dragged = drag ? Date.now() : 0;
  place(pop, at);
  send(pop, "heard", { type: "pop", tab });
  opened = Date.now(); again = false;
  drag ? pop.showInactive() : front(pop);
  toAll({ type: "popped", tab });
  if (drag) watchDrag();
}
function closePop() { clearTimeout(closing); if (!popped) return; popped = ""; dragged = 0; if (alive(pop)) pop.hide(); toAll({ type: "popped", tab: "" }); }
// Opened by a file that is dragged over the strip: it closes again when the file goes somewhere else.
function watchDrag() { setTimeout(() => { if (!dragged) return; if (Date.now() - dragged > 1000) closePop(); else watchDrag(); }, 300); }
function makePop() {
  pop = page("pop.html", { width: 420, height: 440, alwaysOnTop: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, backgroundColor: "#171c27" });
  pop.setAlwaysOnTop(true, "pop-up-menu");
  pop.on("blur", () => {
    if (dragged || !popped) return;
    const age = Date.now() - opened;
    clearTimeout(closing);
    closing = setTimeout(() => { // a moment later: a press on the strip also takes the focus, and decides for itself
      if (!popped || pop.isFocused()) return;
      if (age > 600 || again) return closePop();
      again = true; // not somebody clicking elsewhere: Windows gave the focus back to the app before it
      log(`small window lost the focus after ${age} ms, taken again`);
      front(pop);
    }, 150);
  });
  pop.on("close", (event) => { if (!quitting) { event.preventDefault(); closePop(); } });
}

/* The app window */
function openApp(name) {
  closePop();
  if (alive(win)) { if (name) send(win, "heard", { type: "go", page: name }); if (win.isMinimized()) win.restore(); return front(win); }
  const { x, y, width, height } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea, w = Math.min(980, width), h = Math.min(680, height);
  win = page("app.html", { x: Math.round(x + (width - w) / 2), y: Math.round(y + (height - h) / 2), width: w, height: h, minWidth: 620, minHeight: 420, fullscreenable: false, backgroundColor: "#10141d", icon: path.join(__dirname, "logo.png"), skipTaskbar: !!spot?.shown });
  const mine = win;
  mine.webContents.once("did-finish-load", () => { if (name) send(mine, "heard", { type: "go", page: name }); front(mine); });
  for (const [event, on] of [["show", true], ["restore", true], ["minimize", false], ["closed", false]]) mine.on(event, () => send(strip, "heard", { type: "window", open: on }));
  mine.on("blur", () => { left = Date.now(); }); // the press on the strip has just taken the focus from it
  mine.on("closed", () => { if (win === mine) win = null; });
}
// What the pages need once the helper runs.
function greet() { tell("refresh"); tell("folders"); tell("shortcuts"); tell("arrows"); tell("grid"); placeStrip(); }
// Screens changed: the strip finds its place again, and the wallpaper fits itself.
function fit() {
  if (quitting) return;
  const displays = screen.getAllDisplays();
  log(`screens ${displays.map(({ bounds: b, scaleFactor }) => `${b.width}x${b.height} at ${b.x},${b.y} scale ${scaleFactor}`).join(" | ")}`);
  tell("refresh");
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
  send(win, "heard", { type: "walls", list, now: wallFile() && state.wall, still: !!state.still, saver, wrong });
}
function useWall(name) { before = state.wall || ""; state.wall = name; state.still = false; fell = []; writeState(); hang(); tellWalls(); }
async function addWall(from) {
  wrong = "";
  if (!from) {
    const { filePaths } = await dialog.showOpenDialog(win, { title: "Choose a wallpaper", properties: ["openFile"], filters: [{ name: "Pictures and MP4 videos", extensions: ["mp4", "jpg", "jpeg", "png", "webp", "avif", "gif", "bmp"] }] });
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

/* Files in the file box */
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
    return { name, icon, folder: info.isDirectory(), size: info.size, time: info.ctimeMs };
  }));
  return items.sort((a, b) => b.time - a.time);
}
const tellShelf = async () => toAll({ type: "shelf", items: await shelf() });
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
  await tellShelf();
  return failed;
}

/* Timer: kept as moments, so it stays right after sleep or a restart. It ends here, whichever window is open. */
function checkTimer() {
  const t = state.timer;
  if (!t || t.mode !== "timer" || !t.end || t.end > Date.now()) return;
  t.end = 0; t.left = t.length;
  writeState(); toAll({ type: "state", state });
  send(strip, "heard", { type: "chime" });
  const minutes = Math.round(t.length / 60000);
  notify("Timer finished", `${minutes} ${minutes === 1 ? "minute" : "minutes"}`, "time");
}
function notify(title, body, name) {
  if (!Notification.isSupported()) return;
  const note = new Notification({ title, body, silent: name === "time", icon: nativeImage.createFromPath(path.join(__dirname, "logo.png")) });
  note.on("click", () => openApp(name));
  note.show();
}

/* Phone */
let fresh = [], telling;
const phone = createPhone({
  shelf: SHELF, free, pageFolder: __dirname, log,
  changed: () => { const now = phone.state(); if (now.asking && !asking) openApp("phone"); asking = now.asking; toAll({ type: "phone", ...now }); },
  arrived: (name, from) => {
    tellShelf();
    fresh.push(name); clearTimeout(telling); // many files make one message
    telling = setTimeout(() => { notify(fresh.length === 1 ? fresh[0] : `${fresh.length} files`, `From your ${from}, in the file box`, "shelf"); fresh = []; }, 1500);
  },
  texted: (text, from) => { clipboard.writeText(text); keep(text); notify(text.length > 90 ? `${text.slice(0, 90)}…` : text, `From your ${from}, ready to paste`, "copied"); },
  async thumb(name) {
    const file = path.join(SHELF, name);
    try { return (await nativeImage.createThumbnailFromPath(file, { width: 160, height: 160 })).toJPEG(80); } catch {}
    const image = nativeImage.createFromPath(file); // Windows has no preview of it
    return image.isEmpty() ? null : image.resize({ width: 160 }).toJPEG(80);
  },
});
let asking = "";
const needPhone = (there) => { if (there) return; if (!phone.state().on) phone.on(true); openApp("phone"); }; // it waits on the list until one is connected

/* What the pages may ask for. Anything not listed does not exist for them. */

const REPO = "https://github.com/kedarisettisatwik/coolBar";
const LINKS = { updates: `${REPO}/releases/latest`, problem: `${REPO}/issues` };
const LOOKS = ["paper", "tile", "glass"];
const TOOLS = ["time", "copied", "snap", "shelf", "notes", "calc"];
const asked = {
  async load() { return { state, startup: starts(), version: app.getVersion(), last, texts, popped, phone: phone.state(), items: await shelf(), open: alive(win) && win.isVisible() && !win.isMinimized() }; },
  // Notes, pinned texts, the timer and the switches. The page that changed them has them already.
  save(part) {
    for (const name of ["notes", "pins"]) if (Array.isArray(part[name])) state[name] = part[name];
    if (part.timer && typeof part.timer === "object") state.timer = part.timer;
    if (part.keepShots !== undefined) state.keepShots = !!part.keepShots;
    if (part.strip) for (const tool of TOOLS) if (tool in part.strip) state.strip = { ...state.strip, [tool]: !!part.strip[tool] };
    if (part.paper !== undefined) state.paper = !!part.paper;
    if (["original", ...LOOKS].includes(part.apps)) state.apps = part.apps;
    if (part.collect !== undefined) { state.parts = { ...state.parts, copied: !!part.collect }; if (!part.collect) { texts = []; tellTexts(); } }
    writeState(); toAll({ type: "state", state }, this);
  },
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
  shareAsk: () => toAll({ type: "share" }), // the strip draws them, then asks for "shared"
  shared: () => tell("shared"),
  arrows: (on) => tell("arrows", on ? 1 : 0),
  undress: () => { tell("undress"); lookSoon(); },
  app: (name) => openApp(typeof name === "string" ? name : ""),
  toggle: () => (alive(win) && win.isVisible() && !win.isMinimized() && (win.isFocused() || Date.now() - left < 400) ? (closePop(), win.minimize()) : openApp()), // behind another window it comes forward
  pop: (tab, x) => openPop(tab, x),
  dragOver: (x) => { if (dragged) dragged = Date.now(); else if (x !== undefined && popped !== "shelf") openPop("shelf", x, true); },
  away: () => closePop(),
  width(n) { if (this !== strip?.webContents || !(n > 0 && n < 1000)) return; wide = Math.ceil(n); placeStrip(); },
  frame: (what) => { if (!alive(win)) return; if (what === "close") win.close(); if (what === "min") win.minimize(); if (what === "max") win.isMaximized() ? win.unmaximize() : win.maximize(); },
  // From the welcome window: nothing on this PC changes before this.
  begin({ paper, apps, small, startup }) {
    Object.assign(state, { welcomed: true, paper: !!paper, apps: apps ? "paper" : "original" });
    writeState();
    if (startup) starts(true);
    start(true);
    if (small) tell("small");
    welcome.destroy();
  },
  leave: () => app.quit(),
  link: (name) => { if (Object.hasOwn(LINKS, name)) shell.openExternal(LINKS[name]); },
  logs: () => shell.showItemInFolder(data("log.txt")),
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
  async nextWall() {
    const names = ["", ...(await fs.promises.readdir(WALLS).catch(() => [])).filter((name) => FILMS.test(name) || PHOTOS.test(name))];
    if (names.length > 1) useWall(names[(names.indexOf(wallFile() && state.wall) + 1) % names.length]);
  },
  playWall: () => { state.still = !state.still; writeState(); rest(); tellWalls(); },
  forget: (text) => { texts = texts.filter((t) => t !== text); tellTexts(); phone.gone(text); },
  stash(paths) { if (dragged) { dragged = 0; front(pop); } return stash(paths.map(String)); },
  async unstash(name) { await shell.trashItem(onShelf(name)); phone.gone(name); await tellShelf(); }, // to the Recycle Bin, so a slip can be undone
  toPhone: (name) => { if (!fs.statSync(onShelf(name)).isDirectory()) needPhone(phone.send(name)); },
  textToPhone(text) { text = String(text).trim().slice(0, 20000); if (!text) return; if (!texts.includes(text) && !state.pins?.includes(text)) keep(text); needPhone(phone.sendText(text)); },
  phone: (what) => { ({ on: () => phone.on(true), off: () => phone.on(false), yes: () => phone.allow(true), no: () => phone.allow(false), next: phone.next, bye: phone.bye, firewall: () => shell.openExternal("windowsdefender://network/") })[what]?.(); },
  openFile: (name) => shell.openPath(onShelf(name)),
  copy: (text) => clipboard.writeText(String(text)),
  snip: () => { closePop(); snipUntil = Date.now() + 120000; tell("snip"); },
  startup: (on) => starts(!!on),
  quit: () => app.quit(),
};
ipcMain.handle("ask", (event, name, ...args) => {
  const ours = [strip, pop, win].some((w) => alive(w) && w.webContents === event.sender), first = alive(welcome) && welcome.webContents === event.sender && ["begin", "leave"].includes(name);
  if ((!ours && !first) || !Object.hasOwn(asked, name)) throw new Error("not allowed");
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

// Started by Windows at sign-in there is only the strip; started by hand the window opens too.
const QUIET = ["--quiet"];
function starts(on) {
  if (!app.isPackaged) return false;
  if (on !== undefined) app.setLoginItemSettings({ openAtLogin: on, args: QUIET });
  return app.getLoginItemSettings({ args: QUIET }).openAtLogin;
}
function start(byHand) {
  log(`start ${app.getVersion()} on ${process.getSystemVersion()}, scale ${screen.getPrimaryDisplay().scaleFactor}`);
  if (app.isPackaged && app.getLoginItemSettings().openAtLogin) starts(true); // version 1 wrote it without "--quiet"
  startHelper();
  openStrip();
  makePop();
  fit();
  watchDesk();
  setInterval(checkTimer, 500);
  if (byHand) openApp();
  screen.on("display-metrics-changed", changed);
  screen.on("display-added", changed);
  screen.on("display-removed", changed);
  for (const [name, off] of [["lock-screen", true], ["suspend", true], ["unlock-screen", false], ["resume", false]]) powerMonitor.on(name, () => { away = off; rest(); });
}
app.whenReady().then(() => {
  if (state.welcomed) return start(!process.argv.includes(QUIET[0]));
  welcome = page("welcome.html", { width: 760, height: 560, resizable: false, maximizable: false, fullscreenable: false, center: true, backgroundColor: "#10141d", title: "Welcome to CoolBar" });
  welcome.webContents.once("did-finish-load", () => welcome.show());
  welcome.on("closed", () => { if (!state.welcomed) app.quit(); });
});
// The icon was clicked again while CoolBar runs.
app.on("second-instance", () => { if (alive(welcome)) welcome.focus(); else if (ready) openApp(); });
app.on("window-all-closed", () => {}); // the strip stays
app.on("before-quit", (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  phone.on(false);
  if (show) { show.removeAllListeners(); show.disconnect(); }
  if (!helper) return app.exit();
  helper.stdin.end(); // its exit ends the app
  setTimeout(() => app.exit(), 4000);
});
