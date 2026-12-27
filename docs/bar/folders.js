/* The paper look of the desktop folders */
const SIGNS = ["app-window", "briefcase", "layers", "star", "rocket", "heart", "box", "camera", "wallet", "plane", "music", "gamepad-2", "film", "image", "code", "book-open", "graduation-cap", "shield", "utensils", "sun"];
const HUES = [262, 188, 28, 205, 42, 340, 152, 14, 230, 300, 120, 60];
// What the name says comes first.
const WORDS = [[/admin|secur|private/i, "shield"], [/chapter|book|note|read/i, "book-open"], [/code|dev|script|git|src/i, "code"], [/dine|food|menu|recipe|rest[ao]/i, "utensils"], [/school|college|course|class|scal|study|exam/i, "graduation-cap"], [/work|office|client|job/i, "briefcase"],
  [/video|film|reel|movie/i, "film"], [/photo|picture|image|screenshot/i, "image"], [/music|song|audio/i, "music"], [/game/i, "gamepad-2"], [/bill|bank|money|tax/i, "wallet"], [/trip|travel/i, "plane"], [/app|site|web/i, "app-window"], [/day|sun/i, "sun"]];
const BACK = "M4 14.500A5.500 5.500 0 0 1 9.500 9h8.200c1.500 0 2.900.6 3.900 1.700l1.900 2.100c.5.500 1.200.8 1.900.8h13.100a5.500 5.500 0 0 1 5.500 5.500V34a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z";
const FRONT = "M4 22.500A4.500 4.500 0 0 1 8.500 18h31a4.500 4.500 0 0 1 4.500 4.500V34a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z";
const SIZES = [16, 24, 32, 48, 64, 96, 256];
function folderSvg(hue, sign) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="256" height="256" style="stroke:none"><defs><linearGradient id="f${hue}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="hsl(${hue} 46% 62%)"/><stop offset="1" stop-color="hsl(${hue} 46% 52%)"/></linearGradient></defs><path d="${BACK}" fill="hsl(${hue} 42% 40%)"/><rect x="10" y="5" width="17" height="16" rx="2.500" fill="#f4f6fa" transform="rotate(-5 18 13)"/><rect x="21" y="6" width="17" height="16" rx="2.500" fill="#cfd8e6" transform="rotate(4 29 14)"/><path d="${FRONT}" fill="url(#f${hue})"/><g transform="translate(16 21) scale(.667)" fill="none" stroke="#fff" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round">${$(`#i-${sign}`).innerHTML}</g></svg>`;
}
const lookOf = ({ look }) => { const [, hue, sign] = look.match(/^(\d+)-(.+)$/) || []; return sign && { hue: +hue, sign }; };
async function wear(folder, { hue, sign }) {
  const img = new Image(), pictures = {};
  img.src = `data:image/svg+xml,${encodeURIComponent(folderSvg(hue, sign))}`;
  await img.decode();
  for (const size of SIZES) {
    const canvas = make("canvas", { width: size, height: size }), g = canvas.getContext("2d");
    g.imageSmoothingQuality = "high";
    // The drawing has air around it: a little larger, so it is as big as other icons.
    g.drawImage(img, -size * .06, -size * .03, size * 1.12, size * 1.12);
    pictures[size] = canvas.toDataURL();
  }
  await ask("dress", folder.path, hue, sign, pictures);
}

/* App icons: the app's own logo on a paper card, a tile or glass */
const BASES = {
  paper: () => `<rect x="9" y="5" width="31" height="38" rx="4" fill="#b9c5d6" transform="rotate(6 24 24)"/><path d="M11 4h18l10 10v26a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" fill="#f6f8fb"/><path d="M29 4l10 10h-7a3 3 0 0 1-3-3z" fill="#cbd5e3"/>`,
  tile: (hue) => `<defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop stop-color="hsl(${hue ?? 215} ${hue === null ? 22 : 78}% 93%)"/><stop offset="1" stop-color="hsl(${hue ?? 215} ${hue === null ? 18 : 62}% 80%)"/></linearGradient></defs><rect x="2" y="2" width="44" height="44" rx="11" fill="url(#t)"/>`,
  glass: () => `<rect x="2.500" y="2.500" width="43" height="43" rx="11" fill="#0a0e17" fill-opacity=".86" stroke="#fff" stroke-opacity=".36"/>`,
};
const PLACE = { original: [2, 2, 44], paper: [10, 14.5, 26], tile: [9, 9, 30], glass: [9, 9, 30] }; // left, top and size of the logo, of 48
const imageOf = async (src) => { const img = new Image(); img.src = src; await img.decode(); return img; };
// Old icons sit small in a corner of an empty picture: this cuts the empty part away, so all logos come out the same size.
async function trimmed(png) {
  const img = await imageOf(`data:image/png;base64,${png}`).catch(() => null);
  if (!img) return null;
  const canvas = make("canvas", { width: img.width, height: img.height }), g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const { data, width: W, height: H } = g.getImageData(0, 0, img.width, img.height);
  let l = W, t = H, r = -1, b = -1, x = 0, y = 0, weight = 0;
  for (let i = 0; i < W * H; i++) {
    const [R, G, B, A] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3]];
    if (A < 12) continue;
    const px = i % W, py = (i - px) / W, max = Math.max(R, G, B), min = Math.min(R, G, B), strong = (max - min) * A / 255;
    l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py);
    if (strong > 40) { const h = (max === R ? (G - B) / (max - min) : max === G ? 2 + (B - R) / (max - min) : 4 + (R - G) / (max - min)) * Math.PI / 3; x += Math.cos(h) * strong; y += Math.sin(h) * strong; weight += strong; }
  }
  if (r < l || t > b || (r - l < 3 && b - t < 3)) return null; // nothing to see
  return { canvas, box: [l, t, r - l + 1, b - t + 1], hue: weight > W * H * 2 ? Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360) : null };
}
async function appPictures(logo, look, sizes) {
  const base = look === "original" ? null : await imageOf(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="256" height="256">${BASES[look](logo.hue)}</svg>`)}`), pictures = {};
  for (const size of sizes) {
    const canvas = make("canvas", { width: size, height: size }), g = canvas.getContext("2d"), k = size / 48, [left, top, room] = PLACE[look].map((n) => n * k), [x, y, w, h] = logo.box, fit = room / Math.max(w, h);
    g.imageSmoothingQuality = "high";
    if (base) g.drawImage(base, 0, 0, size, size);
    g.drawImage(logo.canvas, x, y, w, h, left + (room - w * fit) / 2, top + (room - h * fit) / 2, w * fit, h * fit);
    pictures[size] = canvas.toDataURL();
  }
  return pictures;
}
