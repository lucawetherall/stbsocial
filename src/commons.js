/**
 * commons.js — fetch one named painting from Wikimedia Commons, and draw the aids for choosing a crop.
 * Commons asks automated clients for its standard thumbnail widths rather than originals.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { politeFetch } = require("./act-client.js");

const WIDTHS = [3840, 1920]; // largest first; a smaller scan comes back enlarged
const CACHE = path.join(process.cwd(), "cache", "images");

/** "File:Some name.jpg", a Commons page URL or a bare name → "Some_name.jpg". */
function commonsName(s) {
  const last = /^https?:/.test(s) ? decodeURIComponent(new URL(s).pathname.split("/").pop()) : s;
  return last.replace(/^File:/i, "").trim().replace(/ /g, "_");
}

/** Commons keeps each file under the first digits of the MD5 of its name. */
function commonsUrl(file, width) {
  const name = commonsName(file), md5 = crypto.createHash("md5").update(name).digest("hex");
  const at = `${md5[0]}/${md5.slice(0, 2)}/${encodeURIComponent(name)}`;
  if (!width) return `https://upload.wikimedia.org/wikipedia/commons/${at}`;
  return `https://thumb.wikimedia.org/wikipedia/commons/thumb/${at}/${width}px-${encodeURIComponent(name)}`;
}

/** Download the largest standard size there is (then reuse it). Returns the local path. */
async function fetchPainting(file) {
  const name = commonsName(file), ext = path.extname(name).toLowerCase() || ".jpg";
  const stem = path.join(CACHE, `${name.slice(0, -ext.length).replace(/[^\w-]+/g, "-").slice(0, 90)}`);
  for (const w of [...WIDTHS, 0]) if (fs.existsSync(`${stem}-${w}${ext}`)) return `${stem}-${w}${ext}`;
  const tried = [];
  for (const w of [...WIDTHS, 0]) { // 0 = the original, for scans smaller than the thumbnails
    let res;
    try { res = await politeFetch(commonsUrl(file, w)); } catch (e) { tried.push(e.message); continue; }
    if (res.ok && /^image\/(jpeg|png)/.test(res.headers.get("content-type") || "")) {
      fs.mkdirSync(CACHE, { recursive: true });
      fs.writeFileSync(`${stem}-${w}${ext}`, Buffer.from(await res.arrayBuffer()));
      return `${stem}-${w}${ext}`;
    }
    tried.push(`HTTP ${res.status}`);
  }
  throw new Error(`Could not download "${name}" from Wikimedia Commons (${tried.join(", ")}). Check the name; if it says 429, wait a few minutes.`);
}

const svgText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The whole painting under a labelled 0.1 grid, so crops and positions can be read off as fractions. */
async function drawGrid(imagePath, outPath) {
  const { data, info } = await sharp(imagePath).resize({ width: 1400, height: 1400, fit: "inside" }).toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let marks = "";
  for (let i = 1; i < 10; i++) {
    const x = (w * i) / 10, y = (h * i) / 10;
    marks += `<path d="M${x} 0V${h}M0 ${y}H${w}"/><text x="${x + 4}" y="20">.${i}</text><text x="4" y="${y - 5}">.${i}</text>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><style>path{stroke:#fff;stroke-width:2;stroke-opacity:.7}`
    + `text{font:bold 20px sans-serif;fill:#ff0;stroke:#000;stroke-width:4;paint-order:stroke}</style>${marks}</svg>`;
  await sharp(data).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 88 }).toFile(outPath);
}

/** Numbered contact sheet of search results. A thumbnail that fails to load leaves its number and title. */
async function drawOptions(candidates, outPath) {
  const cols = 4, cell = 340, row = 400, layers = [];
  for (const [i, c] of candidates.entries()) {
    const left = (i % cols) * cell, top = Math.floor(i / cols) * row;
    try {
      const res = await politeFetch(commonsUrl(c.file, 330));
      if (res.ok) layers.push({ input: await sharp(Buffer.from(await res.arrayBuffer())).resize(320, 350, { fit: "contain", background: "#222" }).toBuffer(), left: left + 10, top: top + 8 });
    } catch { /* listed by name instead */ }
    layers.push({ left, top: top + 358, input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="40"><text x="12" y="22" font-family="sans-serif" font-size="15" fill="#fff"><tspan font-weight="bold" font-size="20">${i + 1}</tspan>  ${svgText(c.title.slice(0, 34))}</text></svg>`) });
  }
  await sharp({ create: { width: cols * cell, height: Math.ceil(candidates.length / cols) * row, channels: 3, background: "#222" } })
    .composite(layers).jpeg({ quality: 85 }).toFile(outPath);
}

module.exports = { commonsName, commonsUrl, fetchPainting, drawGrid, drawOptions };
