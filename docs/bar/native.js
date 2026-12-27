// Stands in for Windows, so the bar on the website is the app's own page, working in the browser.
const native = (() => {
  let hear = () => {}, id = 20, active = 21;
  const APPS = [["Files", "folder", "#c98a1b"], ["Browser", "globe", "#2f6fd6"], ["Code", "code", "#1f8a8a"], ["Chat", "message-circle", "#2f9e5b"], ["Writer", "file-text", "#3b62c4"], ["Terminal", "terminal", "#39424f"], ["Music", "music", "#b3416b"], ["Photos", "image", "#c2572b"], ["Slides", "presentation", "#b8452f"], ["Tables", "table", "#2b7d4b"], ["Video", "film", "#5548c8"], ["Mail", "mail", "#2d86b8"], ["Maps", "map", "#3c8f6a"], ["Books", "book-open", "#8a5a2b"], ["Camera", "camera", "#5a677c"], ["Games", "gamepad-2", "#7a4fc0"]];
  let windows = APPS.slice(0, 4).map(([name]) => ({ id: id++, key: name, name, title: name, min: false }));
  let files = [{ name: "Holiday plan.pdf", size: 1.4e6 }, { name: "Team photo.jpg", size: 3.2e6 }, { name: "Budget.xlsx", size: 48e3 }];
  const say = (message) => setTimeout(() => hear(message)), show = () => say({ type: "windows", active, list: windows });
  const tell = (icon, text) => setTimeout(() => announce(icon, text), 60);
  const tile = async ([, glyph, colour]) => {
    const image = new Image(), canvas = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
    image.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="96" height="96"><rect width="48" height="48" rx="12" fill="${colour}"/><g transform="translate(10 10) scale(1.167)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${document.querySelector(`#i-${glyph}`).innerHTML}</g></svg>`)}`;
    await image.decode();
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas.toDataURL().split(",")[1];
  };
  const does = {
    load: () => ({
      first: true,
      state: { hours24: !/[AP]M/i.test(new Date().toLocaleTimeString()), notes: [{ text: "Call the dentist", pinned: true }, { text: "Ask Priya for the slides", pinned: false }] },
      last: [{ type: "windows", active, list: windows }, { type: "apps", list: APPS.map(([name]) => ({ id: name, key: name, name })) }, { type: "sensors", battery: true }, { type: "copied", text: "14 Garden Road, second floor" }, { type: "copied", text: "The meeting moved to Thursday at 3" }],
    }),
    icon: async (key) => { const app = APPS.find(([name]) => name === key); if (app) say({ type: "icon", key, png: await tile(app) }); },
    launch: (name) => { windows.push({ id: active = id++, key: name, name, title: name, min: false }); show(); },
    activate: (n) => { active = n; windows.find((w) => w.id === n).min = false; show(); },
    minimise: (n) => { windows.find((w) => w.id === n).min = true; active = 0; show(); },
    close: (n) => { windows = windows.filter((w) => w.id !== n); show(); },
    shelf: () => files,
    unstash: (name) => { files = files.filter((f) => f.name !== name); },
    stash: (names) => { files.unshift(...names.map(({ name, size }) => ({ name, size }))); return []; },
    copy: (text) => { navigator.clipboard?.writeText(text).catch(() => {}); say({ type: "copied", text }); },
    // As in the app: the window is only as tall as the bar until something opens, so it never blocks the page.
    room: (open) => { frameElement?.classList.toggle("room", open); },
    snip: () => tell("scissors", "Opens the Windows snipping tool"),
    quick: () => tell("sliders-horizontal", "Opens Windows quick settings"),
    wifi: () => tell("wifi", "Opens the Windows Wi-Fi list"),
    notifications: () => tell("bell", "Opens Windows notifications"),
    settings: () => tell("settings", "Opens the CoolBar settings"),
    openFile: (name) => tell("external-link", `Opens ${name}`),
  };
  return { ask: async (name, ...args) => does[name]?.(...args), drag: () => {}, pathOf: (file) => file, on: (channel, run) => { hear = run; } };
})();
// The page asks for a tool by name.
addEventListener("message", ({ origin, data }) => { if (origin === location.origin && (data === "" || ["copied", "shelf", "notes", "time", "calc", "apps"].includes(data))) data ? showTab(data) : away(); });
