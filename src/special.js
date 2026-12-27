/**
 * special.js — turns a short spec (specials/<key>.json) into everything the special poster needs.
 *
 * A spec holds only what changes from one service to the next: wording, date, music, and which part of
 * which painting to show. The house look lives in compose.js and templates/special.html. Every position in
 * the painting is a fraction of its width and height (read them off the grid that `art` draws), so the one
 * crop serves the social post and the A3 sheet alike.
 */
const path = require("path");
const { ordinalSuffix } = require("./parse-musiclist.js");
const { isOutOfCopyright } = require("./act-client.js");

const STAR = { size: 74, fall: 92 };          // px; the lower ray stops short of a crop's upper figures
const FOCUS = { rx: 720, ry: 450, strength: 0.5 }; // px ellipse kept in full light
const FOCUS_AT = [530, 450];                  // px on the social post, when the spec gives no focus

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

/** "2027-01-03" → { weekday: "Sunday", day: "3rd January" }. The weekday is worked out, never typed. */
function readDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  const d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!d || d.toISOString().slice(0, 10) !== iso) throw new Error(`"date" must be a real date written YYYY-MM-DD; got "${iso}".`);
  return { weekday: WEEKDAYS[d.getUTCDay()], day: `${+m[3]}${ordinalSuffix(+m[3])} ${MONTHS[+m[2] - 1]}` };
}

/** "Cornelius, arr. Atkins: Three Kings" → { composer, title, text }. Only the first ": " divides them. */
function readPiece(s) {
  const i = String(s).indexOf(": ");
  if (i < 1) throw new Error(`Write each piece as "Composer: Title"; got "${s}".`);
  const composer = s.slice(0, i).trim(), title = s.slice(i + 2).trim();
  return { composer, title, text: `${composer}, ${title}` };
}

/** Check a spec and expand it to a compose() target (without the painting's geometry). */
function expandSpec(spec, key) {
  const missing = ["occasion", "date", "time", "music", "art"].filter((k) => !spec[k]);
  if (missing.length) throw new Error(`${key}: the spec is missing ${missing.join(", ")}.`);
  const { file, path: local, credit, licence, crop } = spec.art;
  if (!file && !local) throw new Error(`${key}: art needs "file" (its name on Wikimedia Commons) or "path".`);
  if (!credit) throw new Error(`${key}: art needs an exact "credit" (credits are never fabricated).`);
  if (!isOutOfCopyright(licence)) throw new Error(`${key}: art "licence" must be public domain or CC0; got "${licence || ""}".`);
  if (!crop || !(crop.width > 0 && crop.width <= 1)) throw new Error(`${key}: art needs "crop": { left, top, width } as fractions of the painting.`);

  const { weekday, day } = readDate(spec.date);
  const lines = [].concat(spec.occasion);
  const music = Object.entries(spec.music).map(([label, pieces]) => ({ label, pieces: pieces.map(readPiece) }));
  return {
    ...spec.look, template: "special", key, occasion: lines.join(" "), occasionLines: lines,
    standfirst: spec.subtitle || "", dateDisplay: `${weekday} ${day}`, when: [weekday, day, spec.time],
    address: spec.address, note: spec.note, captionIntro: spec.caption,
    services: [{ time: spec.time, serviceType: spec.subtitle || "", music }],
    star: spec.star === true ? STAR : spec.star || null,
    attribution: `${credit}. ${/cc-?0|cc-?zero/i.test(licence) ? "CC0" : "Public domain"}${file ? ", via Wikimedia Commons" : ""}.`,
  };
}

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Place the painting on a page: size and offset in px at trim, plus the lit and brightened areas.
 * `image` is { width, height } in px. A taller page shows more above and below the same crop. Where the
 * crop would run off the painting it is moved, and only if it still falls short is it enlarged.
 */
function placeArt(art, image, { height = 1350, bleed = 0 } = {}) {
  const ratio = image.height / image.width;
  const wanted = 1080 / art.crop.width;
  const w = Math.max(wanted, 1080 + 2 * bleed, (height + 2 * bleed) / ratio);
  const h = w * ratio;
  const zoom = w / wanted;
  const rise = (height - 1350) * 0.4; // of a taller page's extra height, two fifths goes above
  const middle = 1080 / 2, eye = FOCUS_AT[1]; // enlarge about the middle of the picture area
  const x = clamp((art.crop.left * wanted + middle) * zoom - middle, bleed, w - 1080 - bleed);
  const y = clamp((art.crop.top * wanted * ratio + eye) * zoom - eye - rise, bleed, h - height - bleed);
  const at = ([fx, fy]) => ({ x: Math.round(fx * w - x), y: Math.round(fy * h - y) });
  const r = Math.round;
  return {
    artSize: `${r(w)}px ${r(h)}px`, focal: `${-r(x)}px ${-r(y)}px`, zoom,
    focus: { ...(art.focus ? at(art.focus) : { x: FOCUS_AT[0], y: r(eye + rise) }), ...FOCUS, ry: FOCUS.ry + r(rise) },
    lift: art.brighten ? {
      ...at(art.brighten.at), rx: r(art.brighten.radius[0] * w), ry: r(art.brighten.radius[1] * h),
      amount: art.brighten.amount || 1.28,
    } : null,
  };
}

/** True sharpness on A3. Commons enlarges small scans to fill its thumbnail sizes, so trust `scanWidth` over the file. */
function printPpi(art, fileWidth, artSize) {
  const pixels = Math.min(fileWidth, art.scanWidth || Infinity);
  return Math.round((pixels * 1080) / parseFloat(artSize) / (297 / 25.4));
}

module.exports = { expandSpec, placeArt, printPpi, readDate, readPiece };
