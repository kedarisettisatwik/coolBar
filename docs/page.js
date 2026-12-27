const bar = document.querySelector("#bar"), row = document.querySelector("#row");
document.querySelectorAll("[data-open]").forEach((button) => { button.onclick = () => bar.contentWindow.postMessage(button.dataset.open, location.origin); });
// A click on the page closes what is open in the bar, like a click on the desktop does.
addEventListener("pointerdown", ({ target }) => { if (!target.closest("[data-open]")) bar.contentWindow.postMessage("", location.origin); });
document.querySelectorAll("[name=look]").forEach((input) => { input.onchange = () => row.querySelectorAll("[data-app]").forEach((img) => { img.src = `img/app-${input.value}-${img.dataset.app}.webp`; }); });
