// The wallpaper: one picture or video that fills the screen behind the desktop icons, at the screen's full resolution.
let film, on = true;
const go = () => { if (film) on ? film.play().catch(() => {}) : film.pause(); };
native.on("heard", (message) => { if (message.type === "play") { on = message.on; go(); } });
native.ask("wall").then(({ src, video, play }) => {
  on = play;
  const el = Object.assign(document.createElement(video ? "video" : "img"), video ? { muted: true, loop: true, playsInline: true, preload: "auto" } : { alt: "" });
  el.onerror = () => native.ask("wallFailed");
  if (video) { film = el; el.onloadeddata = () => (el.videoWidth ? go() : native.ask("wallFailed")); }
  el.src = src;
  document.body.append(el);
});
