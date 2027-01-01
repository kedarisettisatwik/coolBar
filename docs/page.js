const row = document.querySelector("#row");
document.querySelectorAll("[name=look]").forEach((input) => { input.onchange = () => row.querySelectorAll("[data-app]").forEach((img) => { img.src = `img/app-${input.value}-${img.dataset.app}.webp`; }); });
