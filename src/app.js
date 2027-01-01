// The app window: wallpaper, folder icons, what sits on the taskbar, the phone, and the tools.
let folders = [], links = [], arrows = true, samples = {}, gridOn = true, starts = false, page = "wallpaper", opened = "", version = "";
const set = (change) => save(change);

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
  if (page === "folders") draw();
}

let walls = { list: [], now: "", still: false, saver: false, wrong: "" };
function wallpaper() {
  const now = walls.list.find((w) => w.id === walls.now);
  const tile = (w) => { const pic = make("span", { className: "pic" }); if (w.thumb) pic.style.backgroundImage = `url("${w.thumb}")`; else pic.append(icon(w.video ? "film" : "image"));
    return make("div", { className: "wall" }, make("button", { type: "button", role: "radio", ariaLabel: w.name, ariaChecked: String(w.id === walls.now), onclick: () => ask("useWall", w.id) }, pic, make("span", { className: "label" }, w.name, make("small", { textContent: !w.id ? "Your own, unchanged" : w.video ? "Video" : "Picture" }))),
      ...(!w.id ? [] : [iconButton("trash-2", `Remove ${w.name}`, () => ask("dropWall", w.id), { className: "gone" })])); };
  return [...(now?.video ? [make("div", { className: "rows2", style: "margin-bottom:14px" }, row("film", "Video wallpaper", walls.still ? "Paused on this picture" : walls.saver ? "Resting while Energy saver is on" : "Playing without sound. It rests behind a full-size app, on the lock screen and with Energy saver on.", textButton(walls.still ? "Play" : "Pause", () => ask("playWall"))))] : []),
    make("div", { className: "walls", role: "radiogroup", ariaLabel: "Wallpaper" }, ...walls.list.map(tile),
      make("div", { className: "wall" }, make("button", { type: "button", ariaLabel: "Add a picture or video", onclick: () => ask("addWall") }, make("span", { className: "pic add" }, icon("plus")), make("span", { className: "label" }, "Add your own", make("small", { textContent: "Picture or MP4 video" }))))),
    ...(walls.wrong ? [make("p", { className: "wrong", role: "alert", textContent: walls.wrong })] : [])];
}

/* What sits on the taskbar */
const TOOLS = { time: ["timer", "Timer", "Set a timer or stopwatch. Shows the time while one is on."], copied: ["clipboard", "Clipboard", "The texts you copied"], snap: ["scissors", "Screenshot", "Opens the Windows snipping tool"], shelf: ["inbox", "File box", "Drop files on it, drag them out later"], notes: ["square-pen", "Notes", "Write one without opening the app"], calc: ["calculator", "Calculator", "Quick sums"] };
function taskbar() {
  return [...head("Taskbar", "Choose what sits next to the CoolBar icon."),
    make("div", { className: "demo", ariaHidden: "true" }, make("div", {}, make("span", {}, make("img", { src: "logo.png", alt: "" })), ...Object.entries(TOOLS).filter(([id]) => state.strip[id]).map(([id, [image]]) => (id === "time" && begun() ? make("b", { className: "now", textContent: timeText() }) : make("span", {}, icon(image)))))),
    rows(...Object.entries(TOOLS).map(([id, [image, title, about]]) => row(image, title, about, switchFor(state.strip[id], title, (on) => save({ strip: { [id]: on } }))))),
    make("p", { className: "small", textContent: "When there is little room between your apps and the clock, only the CoolBar icon stays." })];
}
setInterval(() => $$(".demo .now").forEach((el) => { el.textContent = timeText(); }), 250);

/* Phone */
function qr(text) {
  const code = qrcode(0, "M"); code.addData(text); code.make();
  const n = code.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) d += `M${x + 3} ${y + 3}h1v1h-1z`;
  const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 ${n + 6} ${n + 6}" role="img" aria-label="Code for your phone's camera" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  return make("div", { className: "qr" }, t.content.firstChild);
}
function connect() {
  const p = phone, go = (what) => () => ask("phone", what), waits = p.out.filter((o) => !o.got).length;
  return [...head("Connect phone", "Send files and texts both ways between your phone and this laptop. Nothing to install on the phone."),
    rows(row("smartphone", "Connection", "Works while this is on and both are on the same Wi-Fi", switchFor(p.on, "Connection", (on) => ask("phone", on ? "on" : "off"))),
      ...(p.name ? [row("check", `${p.name} connected`, p.here ? "Files from it come to the file box, texts to the clipboard. The phone button next to a file or a text sends it there." : "Its page is closed or asleep. Open it again on the phone.", textButton("Disconnect", go("bye")))] : [])),
    ...(p.problem ? [make("p", { className: "wrong", role: "alert", textContent: p.problem })] : []),
    ...(p.asking ? [make("div", { className: "asking", role: "alert" }, make("strong", { textContent: p.asking === "A phone" ? "A phone wants to connect" : `An ${p.asking} wants to connect` }), make("p", { textContent: "It can then send files and texts to this laptop, and sees only what you send it." }), make("div", { className: "two" }, Object.assign(textButton("Allow", go("yes")), { className: "text yes" }), textButton("Don't allow", go("no"))))] : []),
    ...(p.on && p.link && !p.name ? [
      ...(waits ? [make("p", { className: "small", textContent: waits === 1 ? "1 thing waits for your phone. Connect it to send." : `${waits} things wait for your phone. Connect it to send.` })] : []),
      make("div", { className: "pairing" }, qr(p.link), make("ol", {}, ...["Put the phone on the same Wi-Fi as this laptop.", "Open the phone's camera and point it at the code.", "Tap the link that appears.", "Press Allow here."].map((text) => make("li", { textContent: text })))),
      rows(row("shield", "The page does not open?", `Let CoolBar through the Windows firewall.${p.more ? " Or try this laptop's other address." : ""} Some office and hotel Wi-Fi blocks this.`, make("span", { className: "two" }, textButton("Firewall", go("firewall")), ...(p.more ? [textButton("Other address", go("next"))] : []))))] : []),
    make("p", { className: "small", textContent: "Files and texts go straight from one to the other over your Wi-Fi, never over the internet. They are not encrypted on the way, so use a Wi-Fi you trust." })];
}

const PAGES = {
  wallpaper: ["image", "Wallpaper", () => [...head("Wallpaper", "Pick a picture or an MP4 video for your desktop."), ...wallpaper()]],
  folders: ["folder", "Folder icons", () => {    const choice = (free, title, about) => { const b = make("button", { type: "button", className: "choice", role: "radio", ariaChecked: String(gridOn !== free) }, layoutArt(free), make("strong", { textContent: title }), make("small", { textContent: about })); b.onclick = () => ask("grid", !free); return b; };
    return [...head("Folder icons", "How folders and apps look on your desktop."),
      make("div", { className: "choices", role: "radiogroup", ariaLabel: "Icon layout" }, choice(false, "Grid", "Icons line up when you move them"), choice(true, "Freestyle", "Put icons anywhere you like")),
      ...(links.length ? appIcons() : []),
      make("h2", { textContent: "Folders" }),
      rows(row("folder", "Paper folders", "Gives each desktop folder its own colour and symbol", switchFor(state.paper !== false, "Paper folders", (on) => { opened = ""; set({ paper: on }); if (!on) ask("undress"); }))),
      ...(state.paper !== false && folders.some(lookOf) ? [make("div", { className: "rows2", style: "margin-top:12px" }, ...folders.filter(lookOf).map(folderRow))] : [])];
  }],
  taskbar: ["panel-bottom", "Taskbar", taskbar],
  phone: ["smartphone", "Connect phone", connect], line: null,
  time: ["timer", "Timer", () => [...head("Timer", "While it runs, the time shows on the taskbar."), clock()]],
  copied: ["clipboard", "Clipboard", () => [...head("Clipboard", "The last 30 texts you copied, and texts from your phone. Passwords from password managers are left out."), make("div", { className: "rows2 gap" }, row("clipboard", "Collect copied texts", "They are forgotten when CoolBar closes, unless you pin them", switchFor(state.parts.copied !== false, "Collect copied texts", (on) => save({ collect: on, parts: { ...state.parts, copied: on } })))), copiedList()]],
  shelf: ["inbox", "File box", () => [...head("File box", "Keep files here while you work. Drag them to any folder or app, or send them to your phone."), make("div", { className: "rows2 gap" }, row("scissors", "Keep screenshots here", "Screenshots you take with CoolBar go into the file box", switchFor(state.keepShots !== false, "Keep screenshots here", (on) => save({ keepShots: on })))), fileBox()]],
  notes: ["square-pen", "Notes", () => [...head("Notes", "Short notes, always close. Click one to change it."), notes()]],
  calc: ["calculator", "Calculator", () => [...head("Calculator", "Use the buttons or the keyboard."), calculator()]], line2: null,
  general: ["settings", "General", () => [...head("General", "Start-up, updates and closing."), rows(
    row("rocket", "Start with Windows", "Only the taskbar icons, without this window", switchFor(starts, "Start with Windows", async (on) => { starts = await ask("startup", on); draw(); }))),
    make("h2", { textContent: `CoolBar ${version}` }), rows(
      row("download", "New version", "Opens the download page in your browser", textButton("Look", () => ask("link", "updates"))),
      row("bug", "Something wrong?", "Tell us on GitHub. The log holds errors only, never your text or file contents.", make("span", { className: "two" }, textButton("Log", () => ask("logs")), textButton("Report", () => ask("link", "problem")))),
      row("log-out", "Close CoolBar", "Takes the icons off the taskbar. Your own wallpaper from Windows comes back.", textButton("Close", () => ask("quit")))) ]],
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
function draw(outside) {
  if (outside && writing()) return;
  const at = $("#page").scrollTop;
  fill($("#side"), ...Object.entries(PAGES).map(([id, entry]) => { if (!entry) return make("hr"); const b = make("button", { type: "button", title: entry[1], ariaLabel: entry[1], onclick: () => go(id) }, icon(entry[0]), entry[1]); if (id === page) b.setAttribute("aria-current", "page"); return b; }));
  fill($("#page"), ...PAGES[page][2]());
  $("#page").scrollTop = at;
}
function go(id) { if (!PAGES[id]) return; page = id; opened = ""; failed = []; draw(); $("#page").scrollTop = 0; }
for (const what of ["min", "max", "close"]) { const b = $(`#${what}`); b.ariaLabel = b.title; b.onclick = () => ask("frame", what); }

// Files dropped here go into the file box; on the wallpaper page a picture or video becomes the wallpaper.
dropFiles(() => page === "shelf");
addEventListener("dragover", (event) => { if (page !== "wallpaper" || !hasFiles(event)) return; event.dataTransfer.dropEffect = "copy"; $("#page").classList.add("over"); });
addEventListener("dragleave", (event) => { if (!event.relatedTarget) $("#page").classList.remove("over"); });
addEventListener("drop", (event) => { $("#page").classList.remove("over"); const file = event.dataTransfer.files[0]; if (page === "wallpaper" && file) ask("addWall", native.pathOf(file)); });

const on = (...pages) => { if (pages.includes(page)) draw(true); };
Object.assign(heard, {
  go: (m) => go(m.page),
  walls: (m) => { walls = m; on("wallpaper"); },
  copied: (m) => { texts = m.list; on("copied"); },
  shelf: (m) => { items = m.items; on("shelf"); },
  phone: (m) => { phone = m; on("phone", "shelf", "copied"); },
  folders: (m) => { folders = m.list; on("folders"); },
  shortcuts: (m) => { links = m.list; sample(); on("folders"); },
  logo: gotLogo,
  arrows: (m) => { arrows = m.on; on("folders"); },
  grid: (m) => { gridOn = m.on; on("folders"); },
});
begin((all) => {
  version = all.version; starts = all.startup;
  folders = all.last.folders?.list || [];
  links = all.last.shortcuts?.list || [];
  arrows = all.last.arrows?.on ?? true;
  gridOn = all.last.grid?.on ?? true;
  sample();
  draw();
  ask("walls");
  ask("grid"); // it can also be changed in Windows' own menu
});
