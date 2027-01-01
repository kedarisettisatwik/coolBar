// Gives the folders and app shortcuts on the desktop their look. Runs in the strip, the one window that is always there.
/* A new folder on the desktop gets its paper look. The icons themselves, and their menus, are Windows' own. */
let folders = [];
const tried = new Set(); // a folder that cannot be changed is not asked again and again
function dress() {
  if (!state.paper) return;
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
/* App shortcuts get the look chosen in the app window. Those of all users wait until the settings ask for them. */
let links = [], sharing = null;
const asked = new Map(); // shortcut → the look it is getting, so one that cannot be changed is not asked again and again
function dressApps(all) {
  for (const { path, look } of links.filter((l) => (l.look || "original") !== state.apps && (all ? l.shared : !l.shared && asked.get(l.path) !== state.apps))) {
    asked.set(path, state.apps);
    if (state.apps === "original") { ask("dressApp", path); if (all) sharing.delete(path); } else ask("logo", path);
  }
  if (all && !sharing.size) { sharing = null; ask("shared"); }
}
async function gotLogo({ path, id, png }) {
  const look = asked.get(path);
  if (!look || look === "original") return;
  try { const logo = await trimmed(png); if (logo) await ask("dressApp", path, look, id, await appPictures(logo, look, SIZES)); }
  finally { if (sharing?.delete(path) && !sharing.size) { sharing = null; ask("shared"); } }
}

