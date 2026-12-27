// First start: says what CoolBar changes and asks. Until the last button is pressed nothing on the PC is touched.
const $ = (s) => document.querySelector(s), steps = [...document.querySelectorAll(".step")], isOn = (id) => $(`#${id}`).ariaChecked === "true";
let at = 0;
function show() {
  steps.forEach((step, i) => { step.hidden = i !== at; });
  document.querySelectorAll("#dots i").forEach((dot, i) => dot.classList.toggle("now", i === at));
  $("#back").style.visibility = at ? "visible" : "hidden";
  $("#next").textContent = at === steps.length - 1 ? "Start CoolBar" : "Next";
}
$("#back").onclick = () => { at--; show(); };
$("#next").onclick = () => {
  if (at < steps.length - 1) { at++; return show(); }
  $("#next").disabled = true;
  native.ask("begin", { paper: isOn("paper"), apps: isOn("apps"), small: isOn("small"), startup: isOn("startup") });
};
document.querySelectorAll(".switch").forEach((b) => { b.onclick = () => { b.ariaChecked = String(b.ariaChecked !== "true"); }; b.closest(".row").onclick = (event) => { if (event.target !== b) b.click(); }; });
$("#close").onclick = () => native.ask("leave");
addEventListener("contextmenu", (event) => event.preventDefault());
show();
$("#next").focus();
