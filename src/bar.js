const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const icon = (name) => { const t = document.createElement("template"); t.innerHTML = `<svg><use href="#i-${name}"/></svg>`; return t.content.firstChild; };
// An icon button: the title is its tooltip and its name for screen readers.
const iconButton = (name, title, onclick, props) => make("button", { type: "button", title, ariaLabel: title, onclick, ...props }, icon(name));
const nothing = (name, text) => make("div", { className: "empty" }, icon(name), text);
const ask = native.ask;

let state = {
  notes: [], pins: [], events: {}, pinned: [], distracting: [],
  parts: { time: true, copied: true, shelf: true, notes: true, snap: true, calc: true },
  hours24: true, paper: true, apps: "paper",
  timer: { focus: false, mode: "timer", length: 300000, left: 300000, end: 0, from: 0, spent: 0, laps: [] },
};
let saving;
const save = () => { clearTimeout(saving); saving = setTimeout(() => ask("save", state), 150); };

/* Outline of the notch. Every state uses the same commands, so CSS can morph one into the next. */
const notch = $("#notch"), WIDEST = 1600; // as wide as #notch in bar.css
function outline(width, height, radius) {
  const l = (WIDEST - Math.min(width, WIDEST)) / 2, R = WIDEST - l, q = radius * .45, B = 412, t = B - height;
  return `M${l + radius} ${t}L${R - radius} ${t}C${R - q} ${t} ${R} ${t + q} ${R} ${t + radius}L${R} ${B - radius}C${R} ${B - q} ${R - q} ${B} ${R - radius} ${B}` +
    `L${l + radius} ${B}C${l + q} ${B} ${l} ${B - q} ${l} ${B - radius}L${l} ${t + radius}C${l} ${t + q} ${l + q} ${t} ${l + radius} ${t}Z`;
}
function shape() {
  // The open apps may use all the room up to the icons on the right.
  $("#open").style.maxWidth = `${Math.max(80, Math.min(WIDEST, $("#status").offsetLeft) - 48 - ($("#dock").offsetWidth - $("#open").offsetWidth))}px`;
  const closed = Math.max(300, $("#dock").offsetWidth + 24), open = Math.max(640, closed);
  const is = (name) => notch.classList.contains(name);
  const line = is("open") ? outline(open, 412, 24) : outline(is("wide") ? Math.max(480, closed) : closed, 40, 20);
  notch.style.setProperty("--open", `${open}px`);
  notch.style.clipPath = `path("${line}")`;
  $("#rim path").style.d = `path("${line}")`;
  $("#progress").style.width = `${closed - 40}px`;
  // With many apps on a narrow screen the notch steps aside, so it never covers the icons on the right.
  document.documentElement.style.setProperty("--aside", `${Math.min(0, $("#status").offsetLeft - 16 - (innerWidth + closed) / 2)}px`);
}

/* Panels. While one is open the window takes the mouse above the strip too; closed, it never blocks the apps there. */
let shrinking;
function room() {
  clearTimeout(shrinking);
  if (current() || $$(".sheet, #menu").some((el) => !el.hidden)) ask("room", true);
  else shrinking = setTimeout(() => ask("room", false), 360); // after the closing movement
}
const current = () => $("[data-tab][aria-pressed=true]")?.dataset.tab;
let timer;
function hush() { clearTimeout(timer); notch.classList.remove("wide"); shape(); }
function showTab(name) {
  if (name) { closeSheets(); hush(); }
  notch.classList.toggle("open", !!name);
  $$("[data-tab]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tab === name));
  $$(".panel").forEach((panel) => { panel.hidden = panel.id !== name; });
  ({ time: showTime,  calc: showCalc, shelf: showShelf, copied: showCopied, apps: () => { $("#find").value = ""; showApps(); $("#find").focus(); } })[name]?.();
  shape(); room();
}
function announce(name, text) {
  if (current()) return;
  $("#message").replaceChildren(icon(name), make("span", { textContent: text }));
  notch.classList.add("wide");
  shape();
  clearTimeout(timer);
  timer = setTimeout(hush, 3500);
}
$$("[data-tab]").forEach((b) => { b.onclick = () => showTab(current() === b.dataset.tab ? null : b.dataset.tab); });
function closeSheets() {
  $$(".sheet, #menu").forEach((s) => { s.hidden = true; });
  $$("#status [aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", "false"));
  room();
}
function openSheet(id, button) {
  const wasOpen = !$(id).hidden;
  showTab(); closeSheets();
  if (wasOpen) return;
  $(id).hidden = false;
  button.setAttribute("aria-expanded", "true");
  room();
}
const away = () => { showTab(); closeSheets(); };

/* Apps: pinned ones first, then open ones, as the Windows taskbar does */
let open = [], active = 0, apps = [];
const icons = new Map(), wanted = new Set();
function picture(key, name) {
  if (icons.get(key)) return make("img", { src: icons.get(key), alt: "", draggable: false });
  if (!icons.has(key) && !wanted.has(key)) { wanted.add(key); ask("icon", key); }
  return make("span", { className: "letter", textContent: (name || "?")[0].toUpperCase() });
}
const groups = () => {
  const found = new Map(state.pinned.map((p) => [p.key.toLowerCase(), { ...p, windows: [] }]));
  for (const w of open) {
    const key = w.key.toLowerCase();
    if (!found.has(key)) found.set(key, { key: w.key, id: apps.find((a) => a.key.toLowerCase() === key)?.id || w.key, name: apps.find((a) => a.id === w.key)?.name || w.name, windows: [] });
    found.get(key).windows.push(w);
  }
  return [...found.values()].filter((app) => !(focusing() && state.distracting.includes(app.key)));
};
function showDock() {
  const at = $("#open").scrollLeft;
  $("#open").replaceChildren(...groups().map((app) => {
    const front = app.windows.some((w) => w.id === active && !w.min);
    const title = app.windows.length ? app.windows.map((w) => w.title).join("\n") : app.name;
    const button = make("button", { type: "button", title, ariaLabel: app.name, className: `${app.windows.length ? "running" : ""} ${front ? "active" : ""}` }, picture(app.key, app.name));
    button.onclick = () => {
      away();
      if (!app.windows.length) return ask("launch", app.id);
      const i = app.windows.findIndex((w) => w.id === active && !w.min);
      if (i >= 0 && app.windows.length === 1) return ask("minimise", active);
      ask("activate", (i >= 0 ? app.windows[(i + 1) % app.windows.length] : app.windows.find((w) => !w.min) || app.windows[0]).id);
    };
    button.onauxclick = (event) => { if (event.button === 1 && app.windows.length) ask("close", app.windows[0].id); };
    button.oncontextmenu = () => showMenu(app, button);
    return button;
  }));
  $("#open").scrollLeft = at;
  shape();
}
$("#open").addEventListener("wheel", (event) => { $("#open").scrollLeft += event.deltaY; }, { passive: true });
const isPinned = (app) => state.pinned.some((p) => p.key === app.key);
const pin = (app) => { state.pinned = isPinned(app) ? state.pinned.filter((p) => p.key !== app.key) : [...state.pinned, { key: app.key, id: app.id, name: app.name }]; };
const choice = (name, text, onclick) => make("button", { type: "button", onclick }, icon(name), text);
function showMenu(app, from) {
  const pinned = isPinned(app), far = state.distracting.includes(app.key), box = from.getBoundingClientRect(), menu = $("#menu");
  const act = (run) => () => { menu.hidden = true; run(); save(); showDock(); room(); };
  menu.replaceChildren(
    choice(pinned ? "pin-off" : "pin", pinned ? "Unpin from CoolBar" : "Pin to CoolBar", act(() => pin(app))),
    choice(far ? "eye" : "eye-off", far ? "Keep during focus" : "Hide during focus", act(() => { state.distracting = far ? state.distracting.filter((k) => k !== app.key) : [...state.distracting, app.key]; })),
    app.windows?.length ? choice("x", `Close ${app.name}`, act(() => app.windows.forEach((w) => ask("close", w.id)))) : choice("external-link", `Open ${app.name}`, act(() => ask("launch", app.id))));
  menu.hidden = false;
  menu.style.left = `${Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, box.left + box.width / 2 - menu.offsetWidth / 2))}px`;
  menu.style.bottom = `${innerHeight - box.top + 12}px`;
  room();
}
function showApps() {
  const text = $("#find").value.trim().toLowerCase();
  // Names that start with the text come first.
  const found = apps.filter((a) => a.name.toLowerCase().includes(text)).sort((a, b) => b.name.toLowerCase().startsWith(text) - a.name.toLowerCase().startsWith(text) || a.name.localeCompare(b.name));
  $("#apps ul").replaceChildren(...found.map((app) => {
    const button = make("button", { type: "button", title: app.name, ariaLabel: app.name, onclick: () => { away(); ask("launch", app.id); } }, picture(app.id, app.name));
    button.oncontextmenu = () => showMenu({ ...app, windows: [] }, button);
    return make("li", {}, button, iconButton("pin", isPinned(app) ? `Unpin ${app.name}` : `Pin ${app.name} to CoolBar`, () => { pin(app); save(); showDock(); showApps(); }, { className: isPinned(app) ? "pinned" : "" }));
  }));
}
$("#find").oninput = showApps;
$("#find").onkeydown = (event) => { if (event.key === "Enter") $("#apps li button")?.click(); };

/* Copied text. Only pinned text is written to disk; the rest is forgotten when the app closes. */
let copied = [];
function keep(text) {
  if (!text.trim() || !state.parts.copied) return;
  copied = [text, ...copied.filter((t) => t !== text)].slice(0, 30);
  if (current() === "copied") showCopied();
}
function showCopied() {
  const pinned = (text) => state.pins.includes(text), all = [...state.pins, ...copied.filter((t) => !pinned(t))];
  if (!all.length) return $("#copied").replaceChildren(nothing("clipboard", "Text you copy shows up here"));
  $("#copied").replaceChildren(make("ul", { className: "list rows" }, ...all.map((text) => make("li", {}, make("p", { textContent: text.trim() }),
    iconButton("pin", pinned(text) ? "Unpin" : "Pin", () => {
      if (pinned(text)) { state.pins = state.pins.filter((t) => t !== text); copied = [text, ...copied.filter((t) => t !== text)]; } else state.pins.push(text);
      save(); showCopied();
    }, { className: pinned(text) ? "pinned" : "" }),
    iconButton("copy", "Copy", () => { ask("copy", text); away(); announce("check", text.trim()); }),
    iconButton("trash-2", "Delete", () => { state.pins = state.pins.filter((t) => t !== text); copied = copied.filter((t) => t !== text); ask("forget", text); save(); showCopied(); })))));
}

/* Files */
const sizeOf = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);
async function showShelf() {
  const items = await ask("shelf");
  if (!items.length) return $("#shelf").replaceChildren(nothing("inbox", "Drop files here"));
  $("#shelf").replaceChildren(make("ul", { className: "list rows" }, ...items.map((item) => {
    const row = make("li", { draggable: true, title: "Drag into any app, double-click to open" }, item.icon ? make("img", { src: item.icon, alt: "", draggable: false }) : icon(item.folder ? "folder" : "file-text"),
      make("p", {}, item.name, ...(item.folder ? [] : [make("small", { textContent: sizeOf(item.size) })])),
      iconButton("trash-2", "Remove", async () => { await ask("unstash", item.name); showShelf(); }));
    row.ondragstart = (event) => { event.preventDefault(); native.drag(item.name); };
    row.ondblclick = () => { away(); ask("openFile", item.name); };
    return row;
  })));
}
// The notch opens when a file is dragged onto it, and gets out of the way when the file leaves.
let dragTimer;
addEventListener("dragover", (event) => {
  event.preventDefault();
  const ours = event.dataTransfer.types.includes("Files") && state.parts.shelf, on = ours && event.target.closest?.("#notch");
  event.dataTransfer.dropEffect = on ? "copy" : "none";
  clearTimeout(dragTimer);
  dragTimer = setTimeout(() => { $("#shelf").classList.remove("over"); showTab(); }, 500);
  $("#shelf").classList.toggle("over", !!on);
  if (on) { if (current() !== "shelf") showTab("shelf"); } else if (current()) { showTab(); clearTimeout(shrinking); ask("room", false); }
});
addEventListener("drop", async (event) => {
  event.preventDefault();
  clearTimeout(dragTimer);
  $("#shelf").classList.remove("over");
  if (!state.parts.shelf || !event.target.closest?.("#notch")) return;
  const paths = [...event.dataTransfer.files].map(native.pathOf).filter(Boolean);
  const failed = await ask("stash", paths);
  showShelf();
  if (failed.length) { showTab(); announce("triangle-alert", `Could not copy ${failed.join(", ")}`); }
});
$("#snap").onclick = () => { away(); ask("snip"); };

/* Timer and stopwatch. Times are kept as moments, so they stay right after sleep or a restart. */
const T = () => state.timer;
const counting = () => (T().mode === "timer" ? T().end > 0 : T().from > 0);
// While a focus timer runs, apps marked "hide during focus" are minimised and leave the notch.
const focusing = () => T().focus && T().mode === "timer" && T().end > 0;
const timeLeft = () => (T().end ? Math.max(0, T().end - Date.now()) : T().left);
const timeSpent = () => T().spent + (T().from ? Date.now() - T().from : 0);
function clockText(ms, up) {
  const all = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000), h = Math.floor(all / 3600);
  return [...(h ? [h] : []), Math.floor(all / 60) % 60, all % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
const timeText = () => (T().mode === "timer" ? clockText(timeLeft()) : clockText(timeSpent(), true));
function setTimer(minutes) { T().length = T().left = Math.min(600, Math.max(1, minutes)) * 60000; T().end = 0; showTime(); }
function showTime() {
  const t = T(), isTimer = t.mode === "timer", on = counting(), minutes = Math.round(t.length / 60000);
  const mode = (name, image, title) => iconButton(image, title, () => { if (t.mode !== name && on) toggleTime(); t.mode = name; showTime(); }, { ariaPressed: String(t.mode === name) });
  $("#modes").replaceChildren(mode("timer", "hourglass", "Timer"), mode("watch", "timer", "Stopwatch"));
  const go = iconButton(on ? "pause" : "play", on ? "Pause" : "Start", toggleTime, { className: "go" });
  const reset = iconButton("rotate-ccw", "Reset", () => { if (isTimer) { t.end = 0; t.left = t.length; } else { t.from = t.spent = 0; t.laps = []; } showTime(); });
  $("#keys").replaceChildren(...(isTimer
    ? [reset, iconButton("minus", "One minute less", () => setTimer(minutes - 1)), go, iconButton("plus", "One minute more", () => setTimer(minutes + 1)),
      ...[5, 15, 25].map((n) => make("button", { type: "button", textContent: n, title: `${n} minutes`, onclick: () => { t.focus = n === 25; setTimer(n); } })),
      iconButton("focus", "Focus: hide the apps you marked", () => { t.focus = !t.focus; showTime(); }, { ariaPressed: String(t.focus) })]
    : [reset, go, iconButton("flag", "Lap", () => { if (timeSpent()) t.laps.push(timeText()); showTime(); })]));
  $("#laps").replaceChildren(...(isTimer ? [] : t.laps.slice(-8).map((lap) => make("span", { textContent: lap }))));
  save(); showDock(); beat();
}
function toggleTime() {
  const t = T();
  if (t.mode === "timer") { if (t.end) { t.left = timeLeft(); t.end = 0; } else t.end = Date.now() + (t.left || (t.left = t.length)); }
  else if (t.from) { t.spent = timeSpent(); t.from = 0; } else t.from = Date.now();
  if (focusing()) open.filter((w) => !w.min && state.distracting.includes(w.key)).forEach((w) => ask("minimise", w.id));
  showTime();
}
let beating, shown = "";
function beat() {
  clearTimeout(beating);
  const t = T();
  if (t.mode === "timer" && t.end && !timeLeft()) {
    t.end = 0; t.left = t.length;
    if (first) chime(); // not once for every screen
    away();
    announce("hourglass", `${clockText(t.length)} timer finished`);
    return showTime();
  }
  const text = timeText(), tab = $("[data-tab=time]"), live = counting();
  $("#digits").textContent = text;
  tab.classList.toggle("live", live);
  if (live) tab.textContent = text; else tab.replaceChildren(icon("timer"));
  $("#progress").style.transform = `scaleX(${live && t.mode === "timer" ? 1 - timeLeft() / t.length : 0})`;
  if (shown !== `${live}${text.length}`) { shown = `${live}${text.length}`; shape(); }
  if (live) beating = setTimeout(beat, 250);
}
function chime() {
  const audio = new AudioContext(), gain = audio.createGain();
  gain.connect(audio.destination);
  gain.gain.value = .25;
  [0, .25, .5, 1.2, 1.45, 1.7].forEach((at) => { const tone = audio.createOscillator(); tone.frequency.value = 880; tone.connect(gain); tone.start(audio.currentTime + at); tone.stop(audio.currentTime + at + .14); });
  setTimeout(() => audio.close(), 3000);
}

/* Notes: click one to edit it, Enter or clicking away saves */
function editable(note) {
  const p = make("p", { textContent: note.text, contentEditable: "plaintext-only", spellcheck: false, title: "Edit" });
  p.onkeydown = (event) => {
    if (event.key === "Enter") { event.preventDefault(); p.blur(); }
    if (event.key === "Escape") { event.stopPropagation(); p.textContent = note.text; p.blur(); }
  };
  p.onblur = () => { note.text = p.textContent.trim() || note.text; p.textContent = note.text; save(); };
  return p;
}
function showNotes() {
  $("#noteList").replaceChildren(...[...state.notes].sort((a, b) => b.pinned - a.pinned).map((note) => make("li", {}, editable(note),
    iconButton("pin", note.pinned ? "Unpin" : "Pin", () => { note.pinned = !note.pinned; save(); showNotes(); }, { className: note.pinned ? "pinned" : "" }),
    iconButton("trash-2", "Delete", () => { state.notes = state.notes.filter((n) => n !== note); save(); showNotes(); }))));
}
$("#noteForm").onsubmit = (event) => {
  event.preventDefault();
  const text = $("#noteText").value.trim();
  if (!text) return;
  state.notes.unshift({ text, pinned: false });
  $("#noteText").value = "";
  save(); showNotes();
};

/* Calculator: buttons or keyboard */
let sum = "", answer = "";
const KEYS = ["C", "(", ")", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "%", "="];
// Reads numbers, + − × ÷ % and brackets, with the usual order. Returns NaN for a sum that is not finished.
function work(text) {
  const parts = text.match(/\d+\.?\d*|\.\d+|[-+−×÷()%]/g) || [];
  let at = 0;
  const value = () => {
    const part = parts[at++];
    if (part === "−") return -value();
    let n = part === "(" ? add() : parseFloat(part);
    if (part === "(" && parts[at] === ")") at++;
    while (parts[at] === "%") { at++; n /= 100; }
    return n;
  };
  const times = () => { let n = value(); while (parts[at] === "×" || parts[at] === "÷") n = parts[at++] === "×" ? n * value() : n / value(); return n; };
  const add = () => { let n = times(); while (parts[at] === "+" || parts[at] === "−") n = parts[at++] === "+" ? n + times() : n - times(); return n; };
  const n = add();
  return at < parts.length ? NaN : n;
}
const neat = (n) => (Number.isFinite(n) ? String(+n.toPrecision(12)).replace("-", "−") : "");
function press(key) {
  if (key === "C") sum = answer = "";
  else if (key === "back") sum = sum.slice(0, -1);
  else if (key === "=") { if (neat(work(sum))) { answer = sum; sum = neat(work(sum)); } }
  else { if (answer && /[\d.(]/.test(key)) sum = ""; answer = ""; sum += key; }
  showCalc();
}
function showCalc() {
  $("#sum").replaceChildren(make("p", { textContent: answer ? `${answer} =` : /[+−×÷%]/.test(sum) ? neat(work(sum)) : "" }), make("b", { textContent: sum || "0" }),
    iconButton("copy", "Copy", () => ask("copy", (sum || "0").replace("−", "-"))));
  if (!$("#pad").children.length) $("#pad").append(...KEYS.map((key) => make("button", { type: "button", tabIndex: -1, textContent: key, className: key === "=" ? "equals" : "", onclick: () => press(key) })));
}
addEventListener("keydown", (event) => {
  if (event.key === "Escape") return away();
  if (current() !== "calc" || event.ctrlKey || event.altKey) return;
  const key = { "*": "×", x: "×", "/": "÷", "-": "−", Enter: "=", Backspace: "back", Delete: "C" }[event.key] || event.key;
  if (key !== "back" && !KEYS.includes(key)) return;
  event.preventDefault();
  press(key);
});

/* Settings */
const PARTS = ["time", "copied", "shelf", "notes", "snap", "calc"];
// A tool that is off also stops working in the background.
function showParts() {
  for (const part of PARTS) (part === "snap" ? $("#snap") : $(`[data-tab=${part}]`)).hidden = !state.parts[part];
  if (!state.parts.copied) copied = [];
  if (!state.parts.time && counting()) toggleTime();
  shape();
}
/* A new folder on the desktop gets its paper look. The icons themselves, and their menus, are Windows' own. */
let folders = [], first = true;
const tried = new Set(); // a folder that cannot be changed is not asked again and again
function dress() {
  if (!first || !state.paper) return;
  const looks = folders.map(lookOf).filter(Boolean);
  const rare = (list, of) => list.reduce((a, b) => (looks.filter((l) => l[of] === b).length < looks.filter((l) => l[of] === a).length ? b : a)); // the least used, so neighbours differ
  for (const folder of folders.filter((f) => !f.look && !tried.has(f.path)).sort((a, b) => a.name.localeCompare(b.name))) {
    tried.add(folder.path);
    const had = state.desk?.folders?.[folder.name]; // chosen in version 1.1
    const look = had && SIGNS.includes(had.sign) ? had : { hue: rare(HUES, "hue"), sign: WORDS.find(([word]) => word.test(folder.name))?.[1] || rare(SIGNS, "sign") };
    looks.push(look);
    wear(folder, look);
  }
}
/* App shortcuts get the look chosen in the settings. Those of all users wait until the settings ask for them. */
let links = [], sharing = null;
const asked = new Map(); // shortcut → the look it is getting, so one that cannot be changed is not asked again and again
function dressApps(all) {
  if (!first) return;
  for (const { path, look } of links.filter((l) => (l.look || "original") !== state.apps && (all ? l.shared : !l.shared && asked.get(l.path) !== state.apps))) {
    asked.set(path, state.apps);
    if (state.apps === "original") { ask("dressApp", path); if (all) sharing.delete(path); } else ask("logo", path);
  }
  if (all && !sharing.size) { sharing = null; ask("shared"); }
}
async function gotLogo({ path, id, png }) {
  const look = asked.get(path);
  if (!first || !look || look === "original") return;
  try { const logo = await trimmed(png); if (logo) await ask("dressApp", path, look, id, await appPictures(logo, look, SIZES)); }
  finally { if (sharing?.delete(path) && !sharing.size) { sharing = null; ask("shared"); } }
}

/* Right side: Wi-Fi, battery, time, notifications, quick controls */
let ticking;
function tick() {
  const now = new Date(), twelve = !state.hours24;
  $("#now").textContent = now.toLocaleTimeString(twelve ? "en-US" : "en-GB", { hour: twelve ? "numeric" : "2-digit", minute: "2-digit", hour12: twelve });
  clearTimeout(ticking);
  ticking = setTimeout(tick, 60000 - (now % 60000) + 20);
}
const online = () => $("#wifi").replaceChildren(icon(navigator.onLine ? "wifi" : "wifi-off"));
addEventListener("online", online);
addEventListener("offline", online);
navigator.getBattery?.().then((battery) => {
  const show = () => {
    $("#percent").textContent = `${Math.round(battery.level * 100)}%`;
    $("#charge").setAttribute("width", 21 * battery.level);
    $("#battery").title = battery.charging ? "Battery, charging" : "Battery";
    shape();
  };
  battery.onlevelchange = battery.onchargingchange = show;
  show();
});
$("#wifi").onclick = () => { away(); ask("wifi"); };
$("#battery").onclick = $("#gear").onclick = () => { away(); ask("quick"); };
$("#bell").onclick = () => { away(); ask("notifications"); };
$("#settings").onclick = () => { away(); ask("settings"); };

/* Calendar. Click a day to see or add its events. */
let month, chosen;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
function showMonth() {
  const y = month.getFullYear(), m = month.getMonth(), today = dayKey(new Date()), key = dayKey(chosen);
  $("#month").textContent = month.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const cells = [...Array((new Date(y, m, 1).getDay() + 6) % 7).fill(null), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => i + 1)];
  $("#days").replaceChildren(...Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) => make("tr", {}, ...cells.slice(w * 7, w * 7 + 7).map((d) => {
    if (!d) return make("td");
    const date = new Date(y, m, d), k = dayKey(date);
    return make("td", {}, make("button", { type: "button", className: [k === today && "today", k === key && "chosen", state.events[k]?.length && "busy"].filter(Boolean).join(" "), textContent: d, onclick: () => { chosen = date; showMonth(); } }));
  }))));
  $("#eventList").replaceChildren(...(state.events[key] || []).map((text, i) => make("li", {}, make("p", { textContent: text }), iconButton("trash-2", "Delete", () => { state.events[key].splice(i, 1); save(); showMonth(); }))));
}
$("#eventForm").onsubmit = (event) => {
  event.preventDefault();
  const text = $("#eventText").value.trim();
  if (!text) return;
  (state.events[dayKey(chosen)] ??= []).push(text);
  $("#eventText").value = "";
  save(); showMonth();
};
$$("[data-turn]").forEach((b) => { b.onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + +b.dataset.turn, 1); showMonth(); }; });
$("#now").onclick = () => { month = new Date(); chosen = new Date(); showMonth(); openSheet("#calendar", $("#now")); };

/* What Windows tells us */
const heard = {
  // In the order they were opened, the newest last and always in sight.
  windows: (m) => {
    const was = new Map(open.map((w, i) => [w.id, i])), place = (w) => was.get(w.id) ?? open.length, before = active;
    const fresh = m.list.filter((w) => !was.has(w.id)).map((w) => w.key.toLowerCase());
    open = [...m.list].sort((a, b) => place(a) - place(b)); active = m.active; showDock();
    const all = groups(), show = fresh.length ? all.findLastIndex((app) => fresh.includes(app.key.toLowerCase())) : active === before ? -1 : all.findIndex((app) => app.windows.some((w) => w.id === active));
    $("#open").children[show]?.scrollIntoView({ inline: "nearest", block: "nearest" });
  },
  apps: (m) => { apps = m.list; if (current() === "apps") showApps(); showDock(); },
  icon: (m) => {
    icons.set(m.key, m.png ? `data:image/png;base64,${m.png}` : "");
    clearTimeout(heard.drawing); // icons arrive in a stream: redraw once for many
    heard.drawing = setTimeout(() => { showDock(); if (current() === "apps") showApps(); }, 80);
  },
  sensors: (m) => {
    $("#battery").hidden = !m.battery;
    $("#sensors").replaceChildren(...[["mic", "An app is using the microphone"], ["camera", "An app is using the camera"]].filter(([k]) => m[k]).map(([k, title]) => { const light = icon(k); light.classList.add(k); return make("span", { title }, light); }));
    shape();
  },
  copied: (m) => keep(m.text),
  folders: (m) => { folders = m.list; dress(); },
  shortcuts: (m) => { links = m.list; for (const l of links) if ((l.look || "original") === state.apps) asked.delete(l.path); dressApps(); },
  logo: gotLogo,
  share: () => { sharing = new Set(links.filter((l) => l.shared && (l.look || "original") !== state.apps).map((l) => l.path)); if (!sharing.size) return void (sharing = null); dressApps(true); setTimeout(() => { if (sharing) { sharing = null; ask("shared"); } }, 8000); }, // one that never answers must not hold up the rest
  settings: (m) => $("#settings").classList.toggle("lit", m.open),
  say: (m) => announce("triangle-alert", m.text),
  snipped: (m) => { announce("scissors", m.name); if (current() === "shelf") showShelf(); },
  forget: (m) => { copied = copied.filter((t) => t !== m.text); if (current() === "copied") showCopied(); },
  // Changed on another screen. Nothing here may save, or two screens would answer each other for ever.
  state: (m) => { const { paper, apps } = state; take(m.state); if (state.apps !== apps) dressApps(); if (state.paper && !paper) { tried.clear(); dress(); } away(); tick(); showNotes(); showParts(); showDock(); beat(); },
  away: () => { if (!$("#shelf").classList.contains("over")) away(); },
};
native.on("heard", (message) => heard[message.type]?.(message));
addEventListener("pointerdown", ({ target }) => {
  if (!target.closest("#menu") && !$("#menu").hidden) { $("#menu").hidden = true; room(); }
  if (!target.closest("#notch, .sheet, #status, #menu")) away();
});
addEventListener("contextmenu", (event) => event.preventDefault());
addEventListener("resize", shape);

function take(kept) { for (const [name, value] of Object.entries(kept)) state[name] = value && typeof value === "object" && !Array.isArray(value) ? { ...state[name], ...value } : value; document.body.classList.toggle("row", state.bar === "row"); }
ask("load").then(({ state: kept, last, first: isFirst }) => {
  first = isFirst;
  take(kept);
  tick(); online(); showNotes(); showParts(); showTime(); showTab();
  Object.values(last).forEach((message) => heard[message.type]?.(message));
  document.fonts.ready.then(shape);
});
$$("button[title]").forEach((b) => { b.ariaLabel ||= b.title; });
