// What every window of CoolBar shares: small helpers, the saved state, and the timer's arithmetic.
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const icon = (name) => { const t = document.createElement("template"); t.innerHTML = `<svg><use href="#i-${name}"/></svg>`; return t.content.firstChild; };
// An icon button: the title is its tooltip and its name for screen readers.
const iconButton = (name, title, onclick, props) => make("button", { type: "button", title, ariaLabel: title, onclick, ...props }, icon(name));
const ask = native.ask;

let state = {
  notes: [], pins: [], parts: { copied: true }, strip: { time: true, copied: true, snap: true, shelf: true, notes: false, calc: false }, keepShots: true, paper: true, apps: "paper",
  timer: { mode: "timer", length: 300000, left: 300000, end: 0, from: 0, spent: 0, laps: [] },
};
let texts = [], items = [], phone = { out: [] };
function take(kept) { for (const [name, value] of Object.entries(kept)) state[name] = value && typeof value === "object" && !Array.isArray(value) ? { ...state[name], ...value } : value; }
function save(part) { take(part); ask("save", part); draw(); }

/* Times are kept as moments, so they stay right after sleep or a restart. */
const T = () => state.timer;
const counting = () => (T().mode === "timer" ? T().end > 0 : T().from > 0);
const timeLeft = () => (T().end ? Math.max(0, T().end - Date.now()) : T().left);
const timeSpent = () => T().spent + (T().from ? Date.now() - T().from : 0);
const begun = () => counting() || (T().mode === "timer" ? T().left !== T().length : T().spent > 0);
function clockText(ms, up) {
  const all = up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000), h = Math.floor(all / 3600);
  return [...(h ? [h] : []), Math.floor(all / 60) % 60, all % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
const timeText = () => (T().mode === "timer" ? clockText(timeLeft()) : clockText(timeSpent(), true));

const heard = {
  state: (m) => { take(m.state); draw(true); },
  copied: (m) => { texts = m.list; draw(true); },
  shelf: (m) => { items = m.items; draw(true); },
  phone: (m) => { phone = m; draw(true); },
};
native.on("heard", (message) => heard[message.type]?.(message));
addEventListener("contextmenu", (event) => event.preventDefault());
// Files are never opened by the window itself.
addEventListener("dragover", (event) => event.preventDefault());
addEventListener("drop", (event) => event.preventDefault());
const begin = (run) => ask("load").then((all) => { take(all.state); ({ texts, items, phone } = all); run(all); });
