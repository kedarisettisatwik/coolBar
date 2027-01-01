// Puts the app together in app/: pages with their icons drawn in, fonts, and helper.exe compiled from helper/Helper.cs.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const root = path.join(__dirname, ".."), at = (...names) => path.join(root, ...names), read = (file) => fs.readFileSync(at(file), "utf8");
fs.rmSync(at("app"), { recursive: true, force: true });
fs.cpSync(at("src"), at("app"), { recursive: true });

// Every quoted word or #i-name in a page and its scripts that is the name of a Lucide icon goes into that page.
const icon = (name) => at("node_modules/lucide-static/icons", `${name}.svg`);
function draw(from, to, ...scripts) {
  const html = read(from), text = [html, ...scripts.map(read)].join("\n");
  const names = new Set([...text.matchAll(/#i-([a-z0-9-]+)|"([a-z0-9]+(?:-[a-z0-9]+)*)"/g)].map((m) => m[1] || m[2]).filter((name) => fs.existsSync(icon(name))));
  const symbols = [...names].sort().map((name) => `<symbol id="i-${name}" viewBox="0 0 24 24">${fs.readFileSync(icon(name), "utf8").match(/<svg[^>]*>(.*)<\/svg>/s)[1].replace(/\s+/g, " ").trim()}</symbol>`);
  fs.writeFileSync(at(to), html.replace("<!--SPRITE-->", `<svg hidden>${symbols.join("")}</svg>`));
}
draw("src/strip.html", "app/strip.html", "src/strip.js", "src/folders.js");
draw("src/pop.html", "app/pop.html", "src/pop.js", "src/parts.js");
draw("src/app.html", "app/app.html", "src/app.js", "src/parts.js", "src/folders.js");
draw("src/welcome.html", "app/welcome.html"); // wall.html has no icons
draw("src/phone/index.html", "app/phone/index.html", "src/phone/page.js");
fs.mkdirSync(at("app/fonts"));
for (const weight of [200, 500]) fs.copyFileSync(at(`node_modules/@fontsource/urbanist/files/urbanist-latin-${weight}-normal.woff2`), at(`app/fonts/urbanist-${weight}.woff2`));
fs.copyFileSync(at("node_modules/qrcode-generator/dist/qrcode.js"), at("app/qr.js"));

draw("site/index.html", "docs/index.html"); // the website
// The compiler that every Windows has with .NET Framework; Mono's elsewhere.
const compiler = process.platform === "win32" ? path.join(process.env.WINDIR, "Microsoft.NET/Framework64/v4.0.30319/csc.exe") : "mcs";
execFileSync(compiler, ["-nologo", "-target:exe", "-platform:x64", "-optimize", ...(process.platform === "win32" ? [] : ["-sdk:4.5"]), `-out:${at("app/helper.exe")}`, `-win32icon:${at("build/icon.ico")}`, "-r:System.Drawing.dll", "-r:System.Windows.Forms.dll", at("helper/Helper.cs")], { stdio: "inherit" });
console.log("built app/");
