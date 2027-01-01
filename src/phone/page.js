// The page on the phone: sends files to the laptop, and saves what the laptop sends.
const $ = (s) => document.querySelector(s);
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
const icon = (name) => { const t = document.createElement("template"); t.innerHTML = `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`; return t.content.firstChild; };
const sizeOf = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);
const token = location.hash.slice(1);
let screen = "ask", tab = "came", came = [], sent = [], going = [], events, request, seen = new Set();

const button = (text, onclick, props) => make("button", { type: "button", textContent: text, onclick, ...props });
const alone = (image, title, text, ...more) => [...(image ? [make("img", { src: "logo.png", alt: "" })] : []), make("h1", { textContent: title }), make("p", { textContent: text }), ...more];
const pick = (image, text, props, camera) => {
  const input = make("input", { type: "file", ariaLabel: text, ...props });
  if (camera) input.setAttribute("capture", "environment");
  input.onchange = () => { if (input.files.length) add([...input.files]); input.value = ""; };
  return make("label", {}, icon(image), text, input);
};
function picture(src) {
  const doc = () => make("span", { className: "doc" }, icon("file-text"));
  if (!src) return doc();
  const img = make("img", { src, alt: "" });
  img.onerror = () => img.replaceWith(doc());
  return img;
}
const line = (image, name, about, ...end) => make("li", {}, image, make("div", {}, make("b", { textContent: name }), about), ...end);
const small = (text, bad) => make("small", { textContent: text, className: bad ? "bad" : "" });

// Copying on a page without https works only this way.
function copy(text) {
  const area = make("textarea", { value: text, readOnly: true }); area.style.cssText = "position:fixed;top:0;opacity:0;font-size:16px";
  document.body.append(area); area.focus({ preventScroll: true }); area.setSelectionRange(0, text.length);
  const ok = document.execCommand("copy"); area.remove();
  return ok;
}
function words(text) { const body = make("div", { className: "text" }); if (/^https?:\/\/\S+$/i.test(text)) body.append(make("a", { href: text, target: "_blank", rel: "noopener noreferrer", textContent: text })); else body.textContent = text; return body; }
const copyButton = (text) => { const b = button("Copy", () => { const ok = copy(text); b.textContent = ok ? "Copied" : "Hold the text to copy"; b.className = ok ? "copied" : ""; }); return b; };
function cameRow(f) {
  if (f.text) return make("li", {}, words(f.text), copyButton(f.text));
  const image = picture(f.picture && `thumb/${f.id}`);
  return line(f.picture ? make("a", { className: "look", href: `view/${f.id}`, target: "_blank", ariaLabel: `Open ${f.name}` }, image) : image, f.name, small(`${sizeOf(f.size)}${f.got ? ", saved" : ""}`),
    make("a", { className: `save ${f.got ? "got" : ""}`, href: `get/${f.id}`, download: f.name, textContent: f.got ? "Save again" : "Save" }));
}
function goingRow(f) {
  const bar = make("i"); f.bar = bar; bar.style.setProperty("--at", f.at);
  return line(picture(f.src), f.file.name, f.bad ? small(f.bad, true) : bar, ...(f.bad ? [button("Try again", () => { f.bad = ""; f.at = 0; draw(); next(); })] : []));
}
function sentRow(f) { const ok = icon("check"); ok.classList.add("ok"); return f.text ? make("li", {}, words(f.text), ok) : line(picture(f.picture && `thumb/${f.id}`), f.name, small(sizeOf(f.size)), ok); }

const SCREENS = {
  ask: () => alone(true, "Press Allow on your laptop", "This keeps strangers on the same Wi-Fi out.", make("div", { className: "dots", ariaHidden: "true" }, make("span"), make("span"), make("span"))),
  no: () => alone(true, "Not connected", "The laptop did not allow this phone.", button("Ask again", join)),
  old: () => alone(true, "Scan the code again", "On your laptop, open CoolBar, then Connect phone, and scan the code with your camera."),
  lost: () => alone(true, "Can't find your laptop", "Check that both are on the same Wi-Fi and that Connect phone is on in CoolBar.", button("Try again", begin)),
  files: () => {
    const left = going.filter((f) => !f.bad).length, one = (id, text) => make("button", { type: "button", role: "tab", ariaSelected: String(tab === id), textContent: text, onclick: () => { tab = id; draw(); } });
    return [make("header", {}, make("img", { src: "logo.png", alt: "" }), make("div", {}, "Your laptop", make("small", { textContent: "Connected" })), button("Disconnect", bye)),
      make("h1", { textContent: "Send to your laptop" }),
      make("div", { className: "big" }, pick("image", "Photos and videos", { accept: "image/*,video/*", multiple: true }), pick("folder", "Files", { multiple: true }), pick("camera", "Camera", { accept: "image/*" }, true)),
      writer,
      make("div", { className: "tabs", role: "tablist" }, one("came", `From laptop${came.length ? ` (${came.length})` : ""}`), one("sent", `Sent${sent.length ? ` (${sent.length})` : ""}`)),
      ...(tab === "came"
        ? came.length ? [make("ul", { className: "files" }, ...came.map(cameRow))] : [make("p", { className: "note", textContent: "On your laptop, press the phone button next to a file or a copied text. It shows up here." })]
        : [...(left ? [make("p", { className: "note", role: "status", textContent: `Sending, ${left} left. Keep this page open.` })] : []),
          going.length || sent.length ? make("ul", { className: "files" }, ...going.map(goingRow), ...sent.map(sentRow)) : make("p", { className: "note", textContent: "Files you send go to the file box on your laptop, texts to its clipboard." })])];
  },
};
// The writing field is one and the same element, so a text that is being written survives what arrives meanwhile.
const field = make("textarea", { placeholder: "Write a message", ariaLabel: "Message to your laptop", maxLength: 20000, rows: 1 });
const writer = make("form", { className: "say" }, field, make("button", { type: "submit", ariaLabel: "Send message" }, icon("send")));
writer.onsubmit = async (event) => {
  event.preventDefault();
  const text = field.value.trim();
  if (!text) return;
  const res = await fetch("text", { method: "POST", headers: { "X-CoolBar": "1", "Content-Type": "text/plain" }, body: text }).catch(() => null);
  if (!res?.ok) return check();
  field.value = ""; tab = "sent"; draw();
};
function draw() {
  const main = $("#main"), busy = document.activeElement === field;
  main.className = screen === "files" ? "" : "alone"; main.replaceChildren(...SCREENS[screen]());
  if (busy && field.isConnected) field.focus({ preventScroll: true });
}
function go(to) { screen = to; draw(); }

/* Sending: one file after the other */
function add(files) { going.push(...files.map((file) => ({ file, at: 0, src: file.type.startsWith("image/") ? URL.createObjectURL(file) : "" }))); tab = "sent"; draw(); next(); }
function next() {
  const f = going.find((x) => !x.bad);
  if (request || !f) return;
  request = new XMLHttpRequest();
  const end = (bad) => { request = null; if (bad) f.bad = bad; else { going = going.filter((x) => x !== f); if (f.src) URL.revokeObjectURL(f.src); } draw(); next(); };
  request.open("PUT", `up?name=${encodeURIComponent(f.file.name)}`);
  request.setRequestHeader("X-CoolBar", "1");
  request.setRequestHeader("Content-Type", "application/octet-stream");
  request.upload.onprogress = (e) => { f.at = e.total ? e.loaded / e.total : 0; f.bar?.style.setProperty("--at", f.at); };
  request.onload = () => end({ 200: "", 507: "The laptop is full", 401: "Scan the code again" }[request.status] ?? "Did not arrive");
  request.onerror = () => end("Did not arrive");
  request.send(f.file);
}
addEventListener("beforeunload", (e) => { if (request) e.preventDefault(); });

/* The connection */
async function join() {
  go("ask");
  const res = await fetch("join", { method: "POST", headers: { "X-CoolBar": "1" }, body: token }).catch(() => null);
  if (!res) return go("lost");
  if (res.ok) { history.replaceState(null, "", "/"); return listen(); } // the code has done its work
  go(res.status === 403 && token ? "no" : "old");
}
function listen() {
  events?.close();
  events = new EventSource("events");
  let met = false;
  events.onmessage = (e) => {
    const now = JSON.parse(e.data), fresh = now.came.some((f) => !seen.has(f.id));
    now.came.forEach((f) => seen.add(f.id));
    ({ came, sent } = now);
    if (fresh) { if (met) navigator.vibrate?.(80); if (!request) tab = "came"; }
    met = true;
    go("files");
  };
  // EventSource tries again by itself while the phone sleeps; an answer of "who are you" ends it.
  events.onerror = async () => {
    if (events.readyState !== EventSource.CLOSED && met) { setTimeout(check, 4000); return; }
    events.close(); check();
  };
}
async function check() {
  if (events && events.readyState === EventSource.OPEN) return;
  const res = await fetch("me").catch(() => null);
  if (!res) return go("lost");
  if (res.status === 401) { events?.close(); return token && screen === "ask" ? join() : go("old"); }
  listen();
}
async function bye() { events?.close(); request?.abort(); going = []; await fetch("bye", { method: "POST", headers: { "X-CoolBar": "1" } }).catch(() => {}); go("old"); }
function begin() { go("ask"); check(); }
document.addEventListener("visibilitychange", () => { if (!document.hidden && screen !== "ask") check(); });
begin();
