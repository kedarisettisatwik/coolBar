// The settings window: every option with its name, what it does, and a switch.
const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const icon = (name) => { const t = document.createElement("template"); t.innerHTML = `<svg><use href="#i-${name}"/></svg>`; return t.content.firstChild; };
const iconButton = (name, title, onclick, props) => make("button", { type: "button", title, ariaLabel: title, onclick, ...props }, icon(name));
const ask = native.ask;
let state = { parts: {} }, folders = [], links = [], arrows = true, samples = {}, gridOn = true, starts = false, page = "tools", opened = "", version = "";
const set = (change) => ask("set", change); // the answer comes back as "state", for this window and for every notch

const switchFor = (on, title, run) => { const b = make("button", { type: "button", className: "switch", role: "switch", ariaLabel: title, ariaChecked: String(on) }); b.onclick = () => { const now = b.ariaChecked !== "true"; b.ariaChecked = String(now); run(now); }; return b; };
const row = (image, title, about, control) => { const el = make("div", { className: "row" }, icon(image), make("div", { className: "say" }, make("strong", { textContent: title }), make("small", { textContent: about })), control); el.onclick = (e) => { if (e.target.closest("button")) return; const s = el.querySelector(".switch"); s?.click(); }; return el; };
const textButton = (label, run, risky) => { const b = make("button", { type: "button", className: "text", textContent: label }); b.onclick = () => { if (risky && !b.classList.contains("sure")) { b.classList.add("sure"); b.textContent = "Press again"; setTimeout(() => { b.classList.remove("sure"); b.textContent = label; }, 3000); return; } run(); }; return b; };
const head = (title, about) => [make("h1", { textContent: title }), make("p", { className: "about", textContent: about })];
const rows = (...kids) => make("div", { className: "rows2" }, ...kids);
const layoutArt = (free) => { const spots = free ? [[14, 10, -0], [66, 38], [120, 14], [150, 52], [38, 60], [196, 30]] : [[14, 8], [14, 34], [14, 60], [48, 8], [48, 34], [82, 8]]; const s = document.createElement("template"); s.innerHTML = `<svg viewBox="0 0 230 84" preserveAspectRatio="xMidYMid meet"><rect width="230" height="84" rx="8" fill="#1f2c45"/>${spots.map(([x, y], i) => `<rect x="${x}" y="${y}" width="20" height="15" rx="4" fill="hsl(${HUES[i]} 46% 60%)"/>`).join("")}</svg>`; return s.content.firstChild; };

const LOOKS = [["original", "Original"], ["paper", "Paper cards"], ["tile", "Colour tiles"], ["glass", "Dark glass"]];
function appIcons() {
  const now = state.apps || "paper", behind = links.filter((l) => l.shared && (l.look || "original") !== now).length;
  return [make("h2", { textContent: "App icons" }),
    make("div", { className: "looks4", role: "radiogroup", ariaLabel: "App icons" }, ...LOOKS.map(([id, title]) => make("button", { type: "button", className: "choice", role: "radio", ariaLabel: title, ariaChecked: String(now === id), onclick: () => set({ apps: id }) },
      make("span", { className: "trio" }, ...(samples[id] || []).map((src) => make("img", { src, alt: "" }))), make("strong", { textContent: title })))),
    make("div", { className: "rows2", style: "margin-top:12px" },
      ...(behind ? [row("users", behind === 1 ? "1 app for all users" : `${behind} apps for all users`, "Windows asks for administrator permission to change these", textButton("Change", () => ask("shareAsk")))] : []),
      row("corner-up-right", "Shortcut arrows", "Asks for administrator permission. Shows after you sign in again.", switchFor(arrows, "Shortcut arrows", (on) => ask("arrows", on))))];
}
// The first three logos, in every look.
const wanted = new Set();
function sample() { for (const { path } of links.slice(0, 3)) if (!wanted.has(path)) { wanted.add(path); ask("logo", path); } }
async function gotLogo({ path, png }) {
  if (!wanted.has(path) || (samples.original?.length ?? 0) >= 3) return;
  wanted.delete(path); wanted.add(`${path}|done`);
  const logo = await trimmed(png);
  if (!logo) return;
  for (const [id] of LOOKS) (samples[id] ||= []).push((await appPictures(logo, id, [96]))[96]);
  if (page === "desktop") draw();
}

const PAGES = {
  tools: ["scissors", "Tools", () => [...head("Tools", "Turn off the tools you don't use. They leave the bar and stop working in the background."), rows(
    ...[["time", "timer", "Timer", "Timer and stopwatch, with a focus mode"], ["copied", "clipboard", "Clipboard", "Keeps the last 30 texts you copied"], ["shelf", "inbox", "File storage", "Drop files on the bar, drag them out later"], ["notes", "square-pen", "Quick notes", "Short notes you can edit and pin"], ["snap", "scissors", "Screenshots", "Opens the Windows snipping tool"], ["calc", "calculator", "Calculator", "Quick sums with the mouse or keyboard"]]
      .map(([part, image, title, about]) => row(image, title, about, switchFor(state.parts[part] !== false, title, (on) => set({ parts: { [part]: on } })))))]],
  desktop: ["monitor", "Desktop", () => {
    const choice = (free, title, about) => { const b = make("button", { type: "button", className: "choice", role: "radio", ariaChecked: String(gridOn !== free) }, layoutArt(free), make("strong", { textContent: title }), make("small", { textContent: about })); b.onclick = () => ask("grid", !free); return b; };
    return [...head("Desktop", "How your files and folders look on the Windows desktop."),
      make("div", { className: "choices", role: "radiogroup", ariaLabel: "Icon layout" }, choice(false, "Grid", "Icons line up when you move them"), choice(true, "Freestyle", "Put icons anywhere you like")),
      ...(links.length ? appIcons() : []),
      make("h2", { textContent: "Folders" }),
      rows(row("folder", "Paper folders", "Gives each desktop folder its own colour and symbol", switchFor(state.paper !== false, "Paper folders", (on) => { opened = ""; set({ paper: on }); if (!on) ask("undress"); }))),
      ...(state.paper !== false && folders.some(lookOf) ? [make("div", { className: "rows2", style: "margin-top:12px" }, ...folders.filter(lookOf).map(folderRow))] : [])];
  }],
  general: ["settings", "General", () => [...head("General", "Start-up, clock and the Windows taskbar."), rows(
    row("rocket", "Start with Windows", "Opens CoolBar when you sign in", switchFor(starts, "Start with Windows", async (on) => { starts = await ask("startup", on); draw(); })),
    row("clock", "24-hour clock", "Shows 18:30 instead of 6:30 PM", switchFor(state.hours24 !== false, "24-hour clock", (on) => set({ hours24: on }))),
    row("panel-bottom", "Windows taskbar", "Comes back for 15 seconds, for small app icons like OneDrive", textButton("Show now", () => ask("peek")))),
    make("h2", { textContent: `About CoolBar ${version}` }), rows(
      row("download", "New version", "Opens the download page in your browser", textButton("Look", () => ask("link", "updates"))),
      row("bug", "Something wrong?", "Tell us on GitHub. The log holds errors only, never your text or file contents.", make("span", { className: "two" }, textButton("Log", () => ask("logs")), textButton("Report", () => ask("link", "problem"))))) ]],
  power: ["power", "Power", () => [...head("Power", "Restart and shut down ask you to press twice."), rows(
    row("lock", "Lock", "Your apps stay open", textButton("Lock", () => ask("power", "lock"))),
    row("moon-star", "Sleep", "Saves power, your apps stay open", textButton("Sleep", () => ask("power", "sleep"))),
    row("rotate-cw", "Restart", "Closes all apps first", textButton("Restart", () => ask("power", "restart"), true)),
    row("power", "Shut down", "Closes all apps and turns the laptop off", textButton("Shut down", () => ask("power", "shutdown"), true))),
    make("h2", { textContent: "CoolBar" }), rows(row("log-out", "Close CoolBar", "Brings back the normal Windows taskbar. Ctrl+Alt+Q does the same.", textButton("Close", () => ask("quit"))))]],
};
function folderRow(folder) {
  const now = lookOf(folder), open = opened === folder.path, name = (sign) => sign.replace(/-\d*/g, " ").trim();
  const art = document.createElement("template"); art.innerHTML = folderSvg(now.hue, now.sign);
  const top = make("button", { type: "button", className: "top", ariaExpanded: String(open) }, art.content.firstChild, make("span", { textContent: folder.name }), make("small", { textContent: open ? "" : "Change look" }), icon("chevron-down"));
  top.onclick = () => { opened = open ? "" : folder.path; draw(); $(".pick")?.closest(".folder").scrollIntoView({ block: "nearest" }); };
  const el = make("div", { className: "folder" }, top);
  if (open) {
    const change = (part) => { const look = { ...now, ...part }; folder.look = `${look.hue}-${look.sign}`; wear(folder, look); draw(); };
    el.append(make("div", { className: "pick" }, make("span", { textContent: "Colour" }), make("div", {}, ...HUES.map((hue) => { const b = make("button", { type: "button", className: "dot", ariaLabel: `Colour ${hue}`, ariaPressed: String(hue === now.hue), onclick: () => change({ hue }) }); b.style.setProperty("--c", `hsl(${hue} 46% 57%)`); return b; })),
      make("span", { textContent: "Symbol" }), make("div", {}, ...SIGNS.map((sign) => iconButton(sign, name(sign), () => change({ sign }), { ariaPressed: String(sign === now.sign) })))));
  }
  return el;
}
function draw() {
  const at = $("#page").scrollTop, had = document.activeElement?.ariaLabel;
  $("#side").replaceChildren(...Object.entries(PAGES).map(([id, [image, title]]) => { const b = make("button", { type: "button", onclick: () => { page = id; opened = ""; draw(); $("#page").scrollTop = 0; $("#side [aria-current]").focus(); } }, icon(image), title); if (id === page) b.setAttribute("aria-current", "page"); return b; }));
  $("#page").replaceChildren(...PAGES[page][2]());
  $("#page").scrollTop = at;
  if (had) document.querySelectorAll("#page [aria-label]").forEach((el) => { if (el.ariaLabel === had) el.focus({ preventScroll: true }); }); // drawing again must not lose the keyboard's place
}
$("#close").onclick = () => close();
addEventListener("keydown", (event) => { if (event.key === "Escape") close(); });
addEventListener("contextmenu", (event) => event.preventDefault());

const heard = {
  state: (m) => { state = m.state; draw(); },
  folders: (m) => { folders = m.list; if (page === "desktop") draw(); },
  shortcuts: (m) => { links = m.list; sample(); if (page === "desktop") draw(); },
  logo: gotLogo,
  arrows: (m) => { arrows = m.on; if (page === "desktop") draw(); },
  grid: (m) => { gridOn = m.on; if (page === "desktop") draw(); },
};
native.on("heard", (message) => heard[message.type]?.(message));
ask("load").then(({ state: kept, startup, last, version: now }) => {
  version = now;
  state = { parts: {}, ...kept };
  starts = startup;
  folders = last.folders?.list || [];
  links = last.shortcuts?.list || [];
  arrows = last.arrows?.on ?? true;
  gridOn = last.grid?.on ?? true;
  sample();
  draw();
  ask("grid"); // it can also be changed in Windows' own menu
});
