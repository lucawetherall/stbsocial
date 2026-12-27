const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { compose } = require("../src/compose.js");
const { expandSpec, placeArt, printPpi, readDate, readPiece } = require("../src/special.js");
const { a3Page } = require("../src/print.js");
const { commonsName, commonsUrl } = require("../src/commons.js");
const { commonsSearch } = require("../src/act-client.js");

const DIR = path.join(__dirname, "..", "specials");
const read = (f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
const spec = read("epiphany-carols-2027.json");
const painting = { width: 3840, height: 4198 };

test("every spec in specials/ is valid and fills the template", () => {
  for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith(".json"))) {
    const s = read(f), html = compose({ ...expandSpec(s, f), ...placeArt(s.art, painting) });
    assert.doesNotMatch(html, /{{\w+}}|undefined|NaN/, f);
    for (const p of Object.values(s.music).flat().map(readPiece)) {
      assert.ok(html.includes(`<div class="composer">${p.composer}</div><div class="title">${p.title}</div>`), p.title);
    }
  }
});

test("ordinary targets still use the weekly template", () => {
  const html = compose({
    occasion: "The Epiphany", dateDisplay: "Sunday 3rd January",
    services: [{ time: "10.30am", serviceType: "Sung Mass", music: [{ label: "Setting", text: "Darke in F", html: "Darke in F" }] }],
  });
  assert.match(html, /class="scrim-bottom"/);
  assert.doesNotMatch(html, /class="star"|{{\w+}}/);
});

test("dates: the weekday is worked out, and impossible dates are refused", () => {
  assert.deepEqual(readDate("2027-01-03"), { weekday: "Sunday", day: "3rd January" });
  assert.deepEqual(readDate("2027-02-22"), { weekday: "Monday", day: "22nd February" });
  assert.throws(() => readDate("2027-02-30"), /real date/);
  assert.throws(() => readDate("3 January 2027"), /YYYY-MM-DD/);
});

test("pieces divide at the first colon only", () => {
  assert.deepEqual(readPiece("Howells: Requiem: Salvator mundi"),
    { composer: "Howells", title: "Requiem: Salvator mundi", text: "Howells, Requiem: Salvator mundi" });
  assert.throws(() => readPiece("Tribus miraculis"), /Composer: Title/);
});

test("a spec without a credit, a free licence or a time is refused", () => {
  const art = (o) => ({ ...spec, art: { ...spec.art, ...o } });
  assert.throws(() => expandSpec(art({ credit: "" }), "x"), /credit/);
  assert.throws(() => expandSpec(art({ licence: "CC BY-SA 4.0" }), "x"), /public domain/);
  assert.throws(() => expandSpec({ ...spec, time: "" }, "x"), /missing time/);
});

test("several headings and a two-line title all appear", () => {
  const html = compose({
    ...expandSpec({ ...spec, occasion: ["Nine Lessons", "and Carols"], music: { Choir: ["Ord: Adam lay ybounden"], Organ: ["Bach: In dulci jubilo"] } }, "x"),
    ...placeArt(spec.art, painting),
  });
  assert.match(html, /<span>Nine Lessons<\/span><span>and Carols<\/span>/);
  assert.match(html, /class="heading">Choir[\s\S]*Adam lay ybounden[\s\S]*class="heading">Organ[\s\S]*In dulci jubilo/);
});

test("the painting always covers the page, bleed included", () => {
  const nums = (s) => s.match(/-?\d+/g).map(Number);
  const pages = [undefined, a3Page(0), a3Page(3)];
  const images = [painting, { width: 3840, height: 1800 }, { width: 1500, height: 3840 }];
  const crops = [spec.art.crop, { left: 0, top: 0, width: 1 }, { left: 0.8, top: 0.9, width: 0.2 }];
  for (const page of pages) for (const image of images) for (const crop of crops) {
    const p = placeArt({ crop }, image, page), { height, bleed } = page || { height: 1350, bleed: 0 };
    const [w, h] = nums(p.artSize), [x, y] = nums(p.focal), what = JSON.stringify({ page, image, crop, p });
    assert.ok(x <= -bleed + 1 && y <= -bleed + 1, what);
    assert.ok(x + w >= 1080 + bleed - 1 && y + h >= height + bleed - 1, what);
  }
});

test("the brightened figure is the same spot in the painting on both pages", () => {
  const spot = (page) => {
    const p = placeArt(spec.art, painting, page), y = +p.focal.split(" ")[1].replace("px", "");
    return p.lift.y - y;
  };
  assert.ok(Math.abs(spot() - spot(a3Page(3))) <= 1);
});

test("print sharpness counts the scan's own pixels, not an enlarged copy's", () => {
  const { artSize } = placeArt({ crop: { left: 0, top: 0, width: 0.5 } }, painting, a3Page(3));
  assert.equal(printPpi({}, 3840, artSize), 164);
  assert.equal(printPpi({ scanWidth: 1920 }, 3840, artSize), 82);
});

test("Commons names and addresses", () => {
  assert.equal(commonsName("https://commons.wikimedia.org/wiki/File:A_b%2C_c.jpg"), "A_b,_c.jpg");
  assert.equal(commonsName("File:A b.jpg"), "A_b.jpg");
  assert.match(commonsUrl(spec.art.file, 1920), /commons\/thumb\/8\/8b\/Gentile_da_Fabriano.*\/1920px-Gentile/);
});

test("a refusal from Commons is an error, not an empty result", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: { code: "ratelimited", info: "slow down" } })));
  await assert.rejects(commonsSearch("anything", { cache: false }), /slow down/);
});
