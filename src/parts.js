// The tools. The app window and the small window above the taskbar show the same ones.
// New content in an old place: the keyboard's place is kept, and a text that is being written is left alone.
function fill(el, ...kids) {
  const had = el.contains(document.activeElement) && document.activeElement.ariaLabel;
  el.replaceChildren(...kids);
  if (had) [...el.querySelectorAll("[aria-label]")].find((x) => x.ariaLabel === had)?.focus({ preventScroll: true });
}
const writing = () => document.activeElement?.matches("input, [contenteditable]");
const lines = (text, about) => make("div", { className: "lines" }, make("p", { textContent: text, title: text.slice(0, 500) }), ...(about ? [make("small", { textContent: about })] : []));
const empty = (text) => make("p", { className: "none", textContent: text });

/* Timer and stopwatch */
const turn = (change) => save({ timer: { ...T(), ...change } });
const pause = () => (T().mode === "timer" ? { left: timeLeft(), end: 0 } : { spent: timeSpent(), from: 0 });
function clock() {
  const t = T(), isTimer = t.mode === "timer", on = counting(), minutes = Math.round(t.length / 60000);
  const length = (n) => { const ms = Math.min(600, Math.max(1, n)) * 60000; turn({ length: ms, left: ms, end: 0 }); };
  const mode = (name, text) => make("button", { type: "button", textContent: text, ariaLabel: text, ariaPressed: String(t.mode === name), onclick: () => { if (t.mode !== name) turn({ ...pause(), mode: name }); } });
  return make("div", { className: "clock" }, make("div", { className: "seg" }, mode("timer", "Timer"), mode("watch", "Stopwatch")), make("div", { className: "digits", role: "timer", textContent: timeText() }),
    make("div", { className: "keys" }, iconButton("rotate-ccw", "Reset", () => turn(isTimer ? { end: 0, left: t.length } : { from: 0, spent: 0, laps: [] })),
      ...(isTimer ? [iconButton("minus", "One minute less", () => length(minutes - 1))] : []),
      iconButton(on ? "pause" : "play", on ? "Pause" : "Start", () => turn(on ? pause() : isTimer ? { end: Date.now() + (t.left || t.length) } : { from: Date.now() }), { className: "go" }),
      isTimer ? iconButton("plus", "One minute more", () => length(minutes + 1)) : iconButton("flag", "Lap", () => { if (timeSpent()) turn({ laps: [...(t.laps || []), timeText()] }); })),
    isTimer ? make("div", { className: "keys" }, ...[5, 15, 25].map((n) => make("button", { type: "button", className: "num", textContent: `${n} min`, ariaLabel: `${n} minutes`, onclick: () => length(n) })))
      : make("div", { className: "laps" }, ...(t.laps || []).slice(-8).map((lap) => make("span", { textContent: lap }))));
}
setInterval(() => $$(".digits").forEach((el) => { el.textContent = timeText(); }), 250);

/* Copied texts. Only pinned ones are written to disk. */
function copiedList() {
  const pinned = (text) => state.pins.includes(text), all = [...state.pins, ...texts.filter((text) => !pinned(text))];
  const field = make("input", { placeholder: "Write a message to your phone", ariaLabel: "Message to your phone", maxLength: 20000, autocomplete: "off" }), form = make("form", { className: "add" }, field, iconButton("smartphone", "Send to your phone", null, { type: "submit" }));
  form.onsubmit = (event) => { event.preventDefault(); const text = field.value.trim(); if (text) { field.value = ""; ask("textToPhone", text); } };
  if (!all.length) return make("div", {}, form, empty(state.parts.copied === false ? "Collecting is off" : "Text you copy shows up here"));
  const sent = (text) => phone.out.find((o) => o.text === text.trim()), about = (o) => (o.got ? "On your phone" : "Waits for your phone");
  return make("div", {}, form, make("ul", { className: "list" }, ...all.map((text) => make("li", {}, lines(text.trim(), sent(text) && about(sent(text))),
    iconButton("smartphone", "Send to your phone", () => ask("textToPhone", text), { className: sent(text) ? "on" : "" }),
    iconButton("pin", pinned(text) ? "Unpin" : "Pin", () => save({ pins: pinned(text) ? state.pins.filter((t) => t !== text) : [...state.pins, text] }), { className: pinned(text) ? "on" : "" }),
    iconButton("copy", "Copy", () => { ask("copy", text); ask("away"); }),
    iconButton("trash-2", "Delete", () => { ask("forget", text); if (pinned(text)) save({ pins: state.pins.filter((t) => t !== text) }); })))));
}

/* File box: what is dropped here is copied, and can be dragged out to any folder or app, or sent to the phone. */
const sizeOf = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);
let failed = [];
function fileBox() {
  return make("div", { className: "box" }, make("div", { className: "drop" }, icon("inbox"), "Drop files here"),
    ...(failed.length ? [make("p", { className: "wrong", role: "alert", textContent: `Could not copy ${failed.join(", ")}` })] : []),
    ...(items.length ? [make("ul", { className: "list files" }, ...items.map((item) => {
      const sent = phone.out.find((o) => o.name === item.name), about = [item.folder ? "Folder" : sizeOf(item.size), sent && (sent.got ? "saved on your phone" : phone.name ? "on your phone's list" : "waits for your phone")];
      const row = make("li", { draggable: true, title: "Drag to a folder or an app. Double-click to open." }, item.icon ? make("img", { src: item.icon, alt: "", draggable: false }) : icon(item.folder ? "folder" : "file-text"),
        lines(item.name, about.filter(Boolean).join(", ")),
        ...(item.folder ? [] : [iconButton("smartphone", `Send ${item.name} to your phone`, () => ask("toPhone", item.name), { className: sent ? "on" : "" })]),
        iconButton("trash-2", `Delete ${item.name}`, () => ask("unstash", item.name)));
      row.ondragstart = (event) => { event.preventDefault(); native.drag(item.name); };
      row.ondblclick = (event) => { if (!event.target.closest("button")) { ask("openFile", item.name); ask("away"); } };
      return row;
    }))] : []));
}
let leaving;
const hasFiles = (event) => event.dataTransfer.types.includes("Files");
function dropFiles(here) { // here(): is this the moment and the place for the file box?
  addEventListener("dragover", (event) => {
    const on = hasFiles(event) && here();
    event.dataTransfer.dropEffect = on ? "copy" : "none";
    if (!on) return;
    ask("dragOver");
    $$(".drop").forEach((el) => el.classList.add("over"));
    clearTimeout(leaving); leaving = setTimeout(() => $$(".drop").forEach((el) => el.classList.remove("over")), 400);
  });
  addEventListener("drop", async (event) => {
    if (!hasFiles(event) || !here()) return;
    failed = await ask("stash", [...event.dataTransfer.files].map(native.pathOf).filter(Boolean));
    draw();
  });
}

/* Notes: click one to change it, Enter or clicking away saves */
function notes() {
  const field = make("input", { placeholder: "Write a note", ariaLabel: "New note", maxLength: 280, autocomplete: "off" }), form = make("form", { className: "add" }, field, iconButton("plus", "Add note", null, { type: "submit" }));
  form.onsubmit = (event) => { event.preventDefault(); const text = field.value.trim(); if (!text) return; field.value = ""; save({ notes: [{ text, pinned: false }, ...state.notes] }); };
  const row = (note) => {
    const p = make("p", { textContent: note.text, contentEditable: "plaintext-only", spellcheck: false, title: "Click to change", ariaLabel: note.text }), set = (change) => save({ notes: state.notes.map((n) => (n === note ? { ...n, ...change } : n)) });
    p.onkeydown = (event) => { if (event.key === "Enter") { event.preventDefault(); p.blur(); } if (event.key === "Escape") { event.stopPropagation(); p.textContent = note.text; p.blur(); } };
    p.onblur = () => { const text = p.textContent.trim(); if (text && text !== note.text) set({ text }); else p.textContent = note.text; };
    return make("li", {}, p, iconButton("pin", note.pinned ? "Unpin" : "Pin", () => set({ pinned: !note.pinned }), { className: note.pinned ? "on" : "" }), iconButton("trash-2", "Delete", () => save({ notes: state.notes.filter((n) => n !== note) })));
  };
  return make("div", {}, form, state.notes.length ? make("ul", { className: "list" }, ...[...state.notes].sort((a, b) => !!b.pinned - !!a.pinned).map(row)) : empty("No notes yet"));
}

/* Calculator: buttons or keyboard */
let sum = "", answer = "";
const KEYS = ["C", "(", ")", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "%", "="];
// Reads numbers, + − × ÷ % and brackets, with the usual order. Returns NaN for a sum that is not finished.
function work(text) {
  const parts = text.match(/\d+\.?\d*|\.\d+|[-+−×÷()%]/g) || [];
  let at = 0;
  const value = () => {
    const part = parts[at++];
    if (part === "−") return -value();
    let n = part === "(" ? add() : parseFloat(part);
    if (part === "(" && parts[at] === ")") at++;
    while (parts[at] === "%") { at++; n /= 100; }
    return n;
  };
  const times = () => { let n = value(); while (parts[at] === "×" || parts[at] === "÷") n = parts[at++] === "×" ? n * value() : n / value(); return n; };
  const add = () => { let n = times(); while (parts[at] === "+" || parts[at] === "−") n = parts[at++] === "+" ? n + times() : n - times(); return n; };
  const n = add();
  return at < parts.length ? NaN : n;
}
const neat = (n) => (Number.isFinite(n) ? String(+n.toPrecision(12)).replace("-", "−") : "");
function press(key) {
  if (key === "C") sum = answer = "";
  else if (key === "back") sum = sum.slice(0, -1);
  else if (key === "=") { if (neat(work(sum))) { answer = sum; sum = neat(work(sum)); } }
  else { if (answer && /[\d.(]/.test(key)) sum = ""; answer = ""; sum += key; }
  showCalc();
}
function showCalc() {
  $("#sum").replaceChildren(make("p", { textContent: answer ? `${answer} =` : /[+−×÷%]/.test(sum) ? neat(work(sum)) : "" }), make("b", { textContent: sum || "0" }),
    iconButton("copy", "Copy", () => ask("copy", (sum || "0").replace("−", "-"))));
  if (!$("#pad").children.length) $("#pad").append(...KEYS.map((key) => make("button", { type: "button", tabIndex: -1, textContent: key, className: key === "=" ? "equals" : "", onclick: () => press(key) })));
}
function calculator() { setTimeout(showCalc); return make("div", { id: "calc" }, make("div", { id: "sum" }), make("div", { id: "pad" })); }
addEventListener("keydown", (event) => {
  if (!$("#pad") || event.ctrlKey || event.altKey) return;
  const key = { "*": "×", x: "×", "/": "÷", "-": "−", Enter: "=", Backspace: "back", Delete: "C" }[event.key] || event.key;
  if ((key !== "back" && !KEYS.includes(key)) || (key === "=" && document.activeElement?.matches("button"))) return;
  event.preventDefault();
  document.activeElement?.blur(); // so Enter means = from here on
  press(key);
});
