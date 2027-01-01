const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), os = require("os"), path = require("path"), http = require("http");
const createPhone = require("../src/phone.js"), { cleanName, addresses } = createPhone;

test("names from a phone never leave the folder and are fine on Windows", () => {
  for (const name of ["../../x.txt", "..\\..\\x.txt", "C:\\x.txt", "CON", "nul.txt", "a:b.txt", "..", "", " . ", "x\u202egpj.exe", `${"é".repeat(400)}.jpg`]) {
    const made = cleanName(name);
    assert.ok(made && made.length <= 160 && !/[<>:"/\\|?*\u0000-\u001f\u202e]/.test(made) && !/^\.*$/.test(made) && !/[. ]$/.test(made) && !/^(con|nul)(\.|$)/i.test(made), `${JSON.stringify(name)} became ${JSON.stringify(made)}`);
  }
  assert.equal(cleanName("Birthday été.mp4"), "Birthday été.mp4");
});
test("Wi-Fi comes before virtual networks", () => {
  const ip = (address, more) => [{ family: "IPv4", internal: false, address, ...more }];
  assert.deepEqual(addresses({ "vEthernet (WSL)": ip("172.20.0.1"), lo: ip("127.0.0.1", { internal: true }), Ethernet: ip("10.0.0.5"), "Wi-Fi": ip("192.168.1.7"), x: ip("169.254.3.3") }), ["192.168.1.7", "10.0.0.5", "172.20.0.1"]);
});
test("only an allowed phone gets in", { skip: !addresses().length && "no network" }, async () => {
  const shelf = fs.mkdtempSync(path.join(os.tmpdir(), "coolbar-")), texts = [];
  const phone = createPhone({ shelf, free: (n) => n, pageFolder: path.join(__dirname, "../src"), changed() {}, arrived() {}, texted: (t) => texts.push(t), thumb: async () => null, log() {} });
  phone.on(true);
  while (!phone.state().link) await new Promise((r) => setTimeout(r, 20));
  const { host, hash } = new URL(phone.state().link);
  const call = (method, url, body, headers) => new Promise((done, fail) => { const r = http.request(`http://${host}${url}`, { method, headers: { "X-CoolBar": "1", ...headers } }, (res) => { res.resume(); res.on("end", () => done(res)); }); r.on("error", fail); r.end(body); });
  try {
    assert.equal((await call("PUT", "/up?name=a.txt", "x")).statusCode, 401);
    assert.equal((await call("POST", "/join", "wrong")).statusCode, 410);
    const joining = call("POST", "/join", hash.slice(1));
    while (!phone.state().asking) await new Promise((r) => setTimeout(r, 20));
    phone.allow(true);
    const headers = { Cookie: (await joining).headers["set-cookie"][0].split(";")[0] };
    assert.equal((await call("PUT", "/up?name=a.txt", "hello", headers)).statusCode, 200);
    assert.equal(fs.readFileSync(path.join(shelf, "a.txt"), "utf8"), "hello");
    assert.equal((await call("POST", "/text", "hi", headers)).statusCode, 200);
    assert.deepEqual(texts, ["hi"]);
    phone.bye();
    assert.equal((await call("PUT", "/up?name=b.txt", "x", headers)).statusCode, 401);
  } finally { phone.on(false); fs.rmSync(shelf, { recursive: true, force: true }); }
});
