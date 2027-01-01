// The strip on the taskbar: the CoolBar icon, then the tools that are switched on.
let room = Infinity, popped = "", isOpen = false;
const TOOLS = { time: ["timer", "Timer and stopwatch"], copied: ["clipboard", "Clipboard"], snap: ["scissors", "Screenshot"], shelf: ["inbox", "File box"], notes: ["square-pen", "Notes"], calc: ["calculator", "Calculator"] };
const middle = (el) => { const box = el.getBoundingClientRect(); return box.left + box.width / 2; };
// On the press, not on the release. A click without a pointer comes from a screen reader.
function onPress(button, run) { button.onpointerdown = (event) => { if (event.button === 0) run(); }; button.onclick = (event) => { if (!event.detail) run(); }; }
let drawn = "";
function draw() {
  // Drawn again only when something differs: a button that is replaced while it is pressed loses the click.
  const now = JSON.stringify([room, popped, isOpen, state.strip, begun(), counting()]);
  if (now === drawn) return;
  drawn = now;
  const el = $("#strip"), logo = make("button", { type: "button", id: "logo", title: "CoolBar", ariaLabel: "CoolBar", className: isOpen ? "open" : "" }, make("img", { src: "logo.png", alt: "", draggable: false }));
  onPress(logo, () => ask("toggle"));
  const tool = ([id, [image, title]]) => {
    const time = id === "time" && begun(), button = iconButton(image, title, null);
    if (id === "snap") button.onclick = () => ask("snip"); else onPress(button, () => ask("pop", id, middle(button)));
    if (time) { button.className = `time ${counting() ? "" : "held"}`; button.textContent = timeText(); }
    button.ariaExpanded = String(popped === id); button.id = `tool-${id}`;
    return button;
  };
  el.replaceChildren(logo, ...Object.entries(TOOLS).filter(([id]) => state.strip[id]).map(tool));
  // Too little room between the apps and the clock: only the icon stays, and the time while it runs.
  if (el.offsetWidth > room) [...el.children].forEach((b) => { if (b !== logo && !b.classList.contains("time")) b.remove(); });
  if (el.offsetWidth > room) el.replaceChildren(logo);
  tellWidth();
}
let told = 0;
function tellWidth() { const now = $("#strip").offsetWidth; if (now !== told) ask("width", told = now); }
setInterval(() => { const el = $(".time"); if (el && el.textContent !== timeText()) { el.textContent = timeText(); tellWidth(); } }, 250);
$("#strip").oncontextmenu = () => ask("pop", "menu", middle($("#logo")));

/* A file dragged over the strip opens the file box; dropped on the strip itself it goes there too. */
let asked_ = 0, gone;
addEventListener("dragover", (event) => {
  const on = event.dataTransfer.types.includes("Files");
  event.dataTransfer.dropEffect = on ? "copy" : "none";
  if (!on) return;
  $("#strip").classList.add("over"); clearTimeout(gone); gone = setTimeout(() => $("#strip").classList.remove("over"), 400);
  if (Date.now() - asked_ > 150) { asked_ = Date.now(); ask("dragOver", middle($("#tool-shelf") || $("#logo"))); }
});
addEventListener("drop", (event) => { const paths = [...event.dataTransfer.files].map(native.pathOf).filter(Boolean); if (paths.length) ask("stash", paths); });

function chime() {
  const audio = new AudioContext(), gain = audio.createGain();
  gain.connect(audio.destination);
  gain.gain.value = .25;
  [0, .25, .5, 1.2, 1.45, 1.7].forEach((at) => { const tone = audio.createOscillator(); tone.frequency.value = 880; tone.connect(gain); tone.start(audio.currentTime + at); tone.stop(audio.currentTime + at + .14); });
  setTimeout(() => audio.close(), 3000);
}
Object.assign(heard, {
  room: (m) => { room = m.room; draw(); },
  popped: (m) => { popped = m.tab; draw(); },
  window: (m) => { isOpen = m.open; draw(); },
  chime,
  copied: () => {}, shelf: () => {}, phone: () => {},
  state: (m) => { const { paper, apps } = state; take(m.state); if (state.apps !== apps) dressApps(); if (state.paper && !paper) { tried.clear(); dress(); } draw(); },
  folders: (m) => { folders = m.list; dress(); },
  shortcuts: (m) => { links = m.list; for (const l of links) if ((l.look || "original") === state.apps) asked.delete(l.path); dressApps(); },
  logo: gotLogo,
  share: () => { sharing = new Set(links.filter((l) => l.shared && (l.look || "original") !== state.apps).map((l) => l.path)); if (!sharing.size) return void (sharing = null); dressApps(true); setTimeout(() => { if (sharing) { sharing = null; ask("shared"); } }, 8000); }, // one that never answers must not hold up the rest
});
begin((all) => { popped = all.popped; isOpen = all.open; for (const message of Object.values(all.last)) heard[message.type]?.(message); document.fonts.ready.then(() => { drawn = ""; draw(); }); });
