const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { compose } = require("../src/compose.js");

const spec = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "specials", "epiphany-carols-2027.json"), "utf8"));

test("special template: every token is filled and every piece is listed", () => {
  const html = compose({ ...spec, template: "special" });
  assert.doesNotMatch(html, /{{\w+}}/);
  for (const p of spec.services[0].music[0].pieces) {
    assert.ok(html.includes(`<div class="composer">${p.composer}</div><div class="title">${p.title}</div>`), p.title);
  }
  assert.match(html, /<svg class="star"/);
});

test("ordinary targets still use the weekly template", () => {
  const html = compose({
    occasion: "The Epiphany", dateDisplay: "Sunday 3rd January",
    services: [{ time: "10.30am", serviceType: "Sung Mass", music: [{ label: "Setting", text: "Darke in F", html: "Darke in F" }] }],
  });
  assert.match(html, /class="scrim-bottom"/);
  assert.doesNotMatch(html, /class="star"|{{\w+}}/);
});

test("A3 print page: taller sheet, bleed around the trim, same words as the social post", () => {
  const { a3Page } = require("../src/print.js");
  const social = compose({ ...spec, template: "special" });
  const print = compose({ ...spec, ...spec.a3, template: "special", page: { ...a3Page(3), shift: spec.a3.shift } });
  assert.doesNotMatch(print, /{{\w+}}|undefined|NaN/);
  assert.match(print, /--h: 1527\.273px; --b: 10\.909px/);
  const words = (html) => html.slice(html.indexOf('<div class="text"'), html.indexOf("<script>"));
  assert.equal(words(print), words(social));
});
