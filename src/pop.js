// The small window above the strip.
let tab = "";
const item = (image, text, run) => make("button", { type: "button", onclick: () => { ask("away"); run(); } }, icon(image), text);
const TABS = {
  time: () => [clock()], copied: () => [make("h2", { textContent: "Clipboard" }), copiedList()], shelf: () => [make("h2", { textContent: "File box" }), fileBox()],
  notes: () => [make("h2", { textContent: "Notes" }), notes()], calc: () => [calculator()],
  menu: () => [make("div", { className: "menu" }, item("image", "Next wallpaper", () => ask("nextWall")), item("sliders-horizontal", "Choose icons", () => ask("app", "taskbar")), item("log-out", "Close CoolBar", () => ask("quit")))],
};
function draw(outside) { if (tab && !(outside && writing())) fill($("#pop"), ...TABS[tab]()); }
heard.pop = (m) => { tab = m.tab; failed = []; draw(); $("#pop").scrollTop = 0; if (tab === "notes") $(".add input").focus(); };
heard.popped = (m) => { if (!m.tab) { tab = ""; $("#pop").replaceChildren(); } };
addEventListener("keydown", (event) => { if (event.key === "Escape") ask("away"); });
dropFiles(() => tab === "shelf");
begin(() => {});
