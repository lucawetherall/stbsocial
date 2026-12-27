/**
 * print.js — the special poster as an A3 print PDF.
 *
 * The painting's layers (blend modes, masks, brightness) are flattened to one 300 dpi image, because PDF
 * printers handle them unreliably; the type and star stay live vectors on top of it.
 */
const fs = require("fs");
const path = require("path");
const { PDFDocument } = require("pdf-lib");
const { getBrowser, loadFonts } = require("./render.js");

const A3 = { widthMm: 297, heightMm: 420 };
const PX_PER_MM = 1080 / A3.widthMm; // the template is always 1080px wide at trim
const DPI = 300;

/** Template geometry for an A3 page; `bleedMm` extends the painting past the trim on every side. */
function a3Page(bleedMm = 0) {
  return {
    height: +(A3.heightMm * PX_PER_MM).toFixed(3), bleed: +(bleedMm * PX_PER_MM).toFixed(3),
    edge: 64, textTop: 638, className: "a3",
  };
}

/** Chromium rounds the sheet up by a fraction of a point: cut it to the exact size and mark the trim line. */
async function setBoxes(bytes, bleedMm, title) {
  const pt = (mm) => (mm * 72) / 25.4;
  const doc = await PDFDocument.load(bytes);
  const sheet = doc.getPage(0);
  const w = pt(A3.widthMm + 2 * bleedMm), h = pt(A3.heightMm + 2 * bleedMm), y = sheet.getHeight() - h, b = pt(bleedMm);
  sheet.setMediaBox(0, y, w, h); // content is laid out from the top left
  sheet.setCropBox(0, y, w, h);
  sheet.setBleedBox(0, y, w, h);
  sheet.setTrimBox(b, y + b, w - 2 * b, h - 2 * b);
  doc.setTitle(title);
  return doc.save();
}

/** Render composed HTML to a one-page PDF. Returns the template's fit report. */
async function renderHtmlToPdf(html, outPath, { bleedMm = 0, title = "" } = {}) {
  const widthMm = A3.widthMm + 2 * bleedMm, heightMm = A3.heightMm + 2 * bleedMm;
  const width = Math.round(widthMm * PX_PER_MM), height = Math.round(heightMm * PX_PER_MM);
  const page = await (await getBrowser()).newPage();
  try {
    await page.setViewport({ width, height, deviceScaleFactor: (DPI / 25.4) / PX_PER_MM });
    await page.setContent(html, { waitUntil: "networkidle0", timeout: 60000 });
    await loadFonts(page);
    const fit = await page.evaluate(() => window.__fit());

    await page.evaluate(() => document.body.classList.add("pass-art"));
    const art = await page.screenshot({ type: "jpeg", quality: 93, encoding: "base64", clip: { x: 0, y: 0, width, height } });
    await page.evaluate(async (src) => {
      document.body.classList.remove("pass-art");
      document.documentElement.classList.add("pass-type");
      document.querySelectorAll(".art, .lift, .light, .tone, .veil").forEach((e) => e.remove());
      const img = new Image();
      img.className = "flat"; img.src = src;
      document.querySelector(".canvas").prepend(img);
      await img.decode();
    }, `data:image/jpeg;base64,${art}`);

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    await page.emulateMediaType("screen");
    const pdf = await page.pdf({
      width: `${widthMm}mm`, height: `${heightMm}mm`, printBackground: true, pageRanges: "1",
      margin: { top: 0, right: 0, bottom: 0, left: 0 }, scale: (96 / 25.4) / PX_PER_MM,
    });
    fs.writeFileSync(outPath, await setBoxes(pdf, bleedMm, title));
    return fit;
  } finally {
    await page.close();
  }
}

module.exports = { renderHtmlToPdf, a3Page };
