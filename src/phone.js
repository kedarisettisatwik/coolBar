// Files and texts between the phone and this laptop. The phone needs no app: it opens a small page that CoolBar serves on the home network.
// Who may use it: the page's address is secret (the code on the screen), and Allow has to be pressed here for each new phone.
const http = require("http"), crypto = require("crypto"), fs = require("fs"), os = require("os"), path = require("path");
const { pipeline } = require("stream/promises");

const TEXT = 20000; // the longest text
const PORT = 47811; // the same each time, so Windows asks about the network only once
const secret = () => crypto.randomBytes(16).toString("base64url");
const same = (a, b) => { const [x, y] = [a, b].map((t) => crypto.createHash("sha256").update(String(t)).digest()); return !!a && !!b && crypto.timingSafeEqual(x, y); };
const PICTURES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };
const OPEN = { "/": ["phone/index.html", "text/html"], "/page.js": ["phone/page.js", "text/javascript"], "/look.css": ["look.css", "text/css"], "/logo.png": ["logo.png", "image/png"], "/fonts/urbanist-200.woff2": ["fonts/urbanist-200.woff2", "font/woff2"], "/fonts/urbanist-500.woff2": ["fonts/urbanist-500.woff2", "font/woff2"] };
const SAFE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" };

// A name from outside becomes a name that Windows accepts, and never a path.
function cleanName(name) {
  const { name: base, ext } = path.parse(String(name).normalize("NFC").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, "_").replace(/[. ]+$/, ""));
  const short = [...base].slice(0, 120).join("").trim() || "File", end = [...ext].slice(0, 20).join("");
  return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(short.split(".")[0]) ? `_${short}` : short) + end;
}
// This laptop's addresses on the network: Wi-Fi first, those of virtual machines and VPNs last.
function addresses(all = os.networkInterfaces()) {
  const rank = (name) => (/vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|tailscale|zerotier|vpn|\btun|\btap|bluetooth/i.test(name) ? 2 : /wi-?fi|wlan|wireless/i.test(name) ? 0 : 1);
  return Object.entries(all).flatMap(([name, list]) => list.filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254.")).map((a) => ({ address: a.address, rank: rank(name) }))).sort((a, b) => a.rank - b.rank).map((a) => a.address);
}

module.exports = function createPhone({ shelf, free, pageFolder, changed, arrived, texted, thumb, log }) {
  let server = null, host = "", address = "", problem = "", token = "", waiting = null, phone = null, out = [], checking;
  const sockets = new Set();
  const lines = new Set();
  const link = () => `http://${host}/#${token}`;
  const state = () => ({ on: !!server, link: server && host ? link() : "", problem, more: addresses().length > 1, asking: waiting?.name || "", name: phone?.name || "", here: lines.size > 0, out: out.map(({ name, text, got }) => ({ name, text, got })) });
  const forPhone = () => ({ came: out.map(({ id, name, text, size, got }) => (text ? { id, text } : { id, name, size, got, picture: !!PICTURES[path.extname(name).toLowerCase()] })), sent: phone ? phone.sent : [] });
  const tellPhone = () => { if (lines.size) for (const o of out) if (o.text) o.got = true; for (const line of lines) line.write(`data: ${JSON.stringify(forPhone())}\n\n`); };
  const both = () => { tellPhone(); changed(); };

  const answer = (res, code, body = "", type = "text/plain", more = {}) => { res.writeHead(code, { ...SAFE, "Content-Type": `${type}; charset=utf-8`, ...more }); res.end(body); };
  const known = (req) => phone && same((req.headers.cookie || "").match(/(?:^|; )coolbar=([\w-]+)/)?.[1], phone.key);
  function nameOf(agent = "") { return /iphone/i.test(agent) ? "iPhone" : /ipad/i.test(agent) ? "iPad" : /android/i.test(agent) ? "Android phone" : "A phone"; }

  async function bodyOf(req, most) {
    const parts = []; let size = 0;
    for await (const part of req) { if ((size += part.length) > most) return null; parts.push(part); }
    return Buffer.concat(parts).toString("utf8");
  }
  const sentList = (item) => { phone.sent.unshift({ id: secret(), ...item }); phone.sent.length = Math.min(phone.sent.length, 200); };
  async function read(req, res) {
    const text = (await bodyOf(req, TEXT * 4))?.trim();
    if (!phone || !text || text.length > TEXT) return answer(res, 413);
    sentList({ text });
    answer(res, 200);
    texted(text, phone.name);
    both();
  }
  async function join(req, res) {
    const body = await bodyOf(req, 500);
    if (!same(body, token)) return answer(res, 410); // an old code
    if (waiting) return answer(res, 429);
    const mine = waiting = { name: nameOf(req.headers["user-agent"]), res };
    const over = () => { if (waiting === mine) { waiting = null; changed(); } };
    res.on("close", over);
    setTimeout(() => { if (waiting === mine) { over(); answer(res, 408); } }, 90000).unref();
    changed();
  }
  function allow(yes) {
    if (!waiting) return;
    const { res, name } = waiting;
    waiting = null;
    if (!yes) { answer(res, 403); return changed(); }
    drop(false);
    phone = { key: secret(), name, sent: [] };
    token = secret(); // the code on the screen was for this phone; the next one needs a new code
    answer(res, 200, "{}", "application/json", { "Set-Cookie": `coolbar=${phone.key}; HttpOnly; SameSite=Strict; Path=/` });
    changed();
  }
  function drop(forget = true) { phone = null; for (const line of lines) line.end(); lines.clear(); if (forget) out = []; }

  async function take(req, res, name) {
    const mine = phone, temp = path.join(shelf, `${secret()}.copying`);
    try {
      await pipeline(req, fs.createWriteStream(temp, { flags: "wx" }));
      if (phone !== mine) throw Object.assign(new Error("gone"), { code: "GONE" });
      const size = fs.statSync(temp).size, kept = free(cleanName(name));
      fs.renameSync(temp, path.join(shelf, kept));
      sentList({ name: kept, size, picture: !!PICTURES[path.extname(kept).toLowerCase()] });
      answer(res, 200);
      arrived(kept, phone.name);
      both();
    } catch (error) {
      fs.rm(temp, { force: true }, () => {});
      if (!["ERR_STREAM_PREMATURE_CLOSE", "ECONNRESET", "ABORT_ERR"].includes(error.code)) log(`phone: ${error.code || error.message}`);
      if (!res.destroyed && !res.headersSent) answer(res, error.code === "ENOSPC" ? 507 : 500);
    }
  }
  async function give(res, item, inline) {
    const file = path.join(shelf, item.name), type = PICTURES[path.extname(item.name).toLowerCase()];
    const handle = await fs.promises.open(file).catch(() => null);
    if (!handle) { out = out.filter((o) => o !== item); both(); return answer(res, 404); }
    const { size } = await handle.stat();
    res.writeHead(200, { ...SAFE, "Content-Type": inline && type ? type : "application/octet-stream", "Content-Length": size, "Content-Disposition": `${inline && type ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(item.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` });
    try {
      await pipeline(handle.createReadStream(), res);
      if (!inline && !item.got) { item.got = true; both(); }
    } catch {} // stopped on the phone
  }

  async function serve(req, res) {
    // Only under its own address: a website that points its name at this laptop gets nothing.
    if (req.headers.host !== host) return answer(res, 421);
    const url = new URL(req.url, `http://${host}`), { pathname } = url;
    if (req.method === "GET" && Object.hasOwn(OPEN, pathname)) { const [file, type] = OPEN[pathname]; return answer(res, 200, await fs.promises.readFile(path.join(pageFolder, file)), type); }
    if (req.method !== "GET" && req.headers["x-coolbar"] !== "1") return answer(res, 403); // other websites cannot send this
    if (req.method === "POST" && pathname === "/join") return join(req, res);
    if (!known(req)) return answer(res, 401);
    if (req.method === "POST" && pathname === "/bye") { drop(); answer(res, 200); return changed(); }
    if (req.method === "PUT" && pathname === "/up") return take(req, res, url.searchParams.get("name") || "File");
    if (req.method === "POST" && pathname === "/text") return read(req, res);
    if (req.method !== "GET") return answer(res, 405);
    if (pathname === "/me") return answer(res, 200);
    if (pathname === "/events") {
      res.writeHead(200, { ...SAFE, "Content-Type": "text/event-stream" });
      lines.add(res);
      const beat = setInterval(() => res.write(":\n\n"), 15000);
      res.on("close", () => { clearInterval(beat); lines.delete(res); changed(); });
      return both();
    }
    const [, what, id] = pathname.match(/^\/(get|view|thumb)\/([\w-]{22})$/) || [];
    const item = id && (out.find((o) => o.id === id) || (what === "thumb" && phone.sent.find((o) => o.id === id)));
    if (!item?.name) return answer(res, 404);
    if (what === "thumb") { const picture = await thumb(item.name); return picture ? answer(res, 200, picture, "image/jpeg") : answer(res, 404); }
    return give(res, item, what === "view");
  }

  function start(skip) {
    const list = addresses();
    problem = "";
    if (!list.length) { stop(true); problem = "This laptop is not on a network. Connect it to Wi-Fi first."; return changed(); }
    const next = skip ? list[(list.indexOf(address) + 1) % list.length] : list.includes(address) ? address : list[0];
    stop(true);
    address = next; token = secret();
    const mine = server = http.createServer((req, res) => serve(req, res).catch((error) => { log(`phone: ${error.code || error.message}`); if (!res.headersSent) answer(res, 500); else res.destroy(); }));
    mine.requestTimeout = 0; // a long video takes its time
    let port = PORT;
    mine.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
    mine.on("error", (error) => {
      if (server !== mine) return;
      if (error.code === "EADDRINUSE" && port === PORT) return mine.listen(port = 0, address); // another program has it: any free one
      log(`phone: ${error.code}`); stop(true); problem = "Windows did not let CoolBar open the connection."; changed();
    });
    mine.on("listening", () => { host = `${address}:${mine.address().port}`; changed(); });
    mine.listen(port, address);
    checking = setInterval(() => { if (!addresses().includes(address)) start(); }, 5000); // moved to another network
    changed();
  }
  function stop(keep) { // what waits for the phone can wait on
    clearInterval(checking);
    const was = server;
    server = null; host = ""; waiting = null; drop(!keep);
    was?.close(); for (const socket of sockets) socket.destroy();
    sockets.clear();
  }
  return {
    state, allow,
    on: (yes) => { if (yes) start(); else { stop(); problem = ""; changed(); } },
    next: () => start(true),
    bye: () => { drop(); changed(); },
    // Says whether a phone is there to get it. Without one it waits until a phone connects.
    send(name) {
      const size = fs.statSync(path.join(shelf, name)).size;
      out = [{ id: secret(), name, size, got: false }, ...out.filter((o) => o.name !== name)];
      both();
      return !!phone;
    },
    sendText(text) { out = [{ id: secret(), text, got: false }, ...out.filter((o) => o.text !== text)]; both(); return !!phone; },
    gone: (name) => { if (out.some((o) => name === (o.text || o.name))) { out = out.filter((o) => name !== (o.text || o.name)); both(); } },
  };
};
Object.assign(module.exports, { cleanName, addresses });
