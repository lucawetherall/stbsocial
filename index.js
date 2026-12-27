#!/usr/bin/env node
/**
 * stbarnabas-social — orchestrator.
 *
 *   node index.js parse  [out/services.json]   music-list.html → date objects (canonical shape)
 *   node index.js images [out/services.json]    per target: manifest cache → ACT/Wikidata → Commons
 *   node index.js review                         interactive approval; downloads + writes manifest
 *   node index.js build                          compose + render every approved target → out/
 *   node index.js art "words" | "File:…"         find or vet a painting for a special
 *   node index.js special <spec.json>            special service: social post, caption and A3 posters
 *
 * `parse` and `build` are non-interactive and re-runnable; `review` is the only interactive
 * step. The tool produces files for manual posting — it never posts anywhere.
 */

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const OUT = path.join(ROOT, "out");
const CFG = () => JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));

function die(msg) {
  console.error("\n✖ " + msg + "\n");
  process.exit(1);
}
function requireInput(file, what) {
  if (!fs.existsSync(file)) die(`Missing ${what}: ${path.relative(ROOT, file)} — place it and re-run (no guessing).`);
}

// ── parse ───────────────────────────────────────────────────────
function cmdParse(outFile) {
  const { parseMusicListFile } = require("./src/parse-musiclist.js");
  const listFile = path.join(ROOT, "samples", "music-list.html");
  requireInput(listFile, "music list");
  const dates = parseMusicListFile(listFile);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(dates, null, 2));
  console.log(`Parsed ${dates.length} date objects (${dates.reduce((n, d) => n + d.services.length, 0)} services) → ${path.relative(ROOT, outFile)}`);
}

// ── images ──────────────────────────────────────────────────────
async function cmdImages(servicesFile) {
  requireInput(servicesFile, "services.json (run `parse` first)");
  const { buildAllTargets } = require("./src/targets.js");
  const { sourceCandidates } = require("./src/act-client.js");
  const dates = JSON.parse(fs.readFileSync(servicesFile, "utf8"));
  const targets = buildAllTargets(dates);

  // Process a few targets concurrently — the per-host throttle in act-client keeps each
  // service polite, while pipelining lets Commons work proceed during Wikidata waits.
  const CONCURRENCY = 4;
  const results = new Array(targets.length);
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const i = next++;
      const t = targets[i];
      const { candidates, axisUsed, needsManual } = await sourceCandidates(t);
      console.log(`  ${t.serviceKey} (${t.occasion}) — ${candidates.length} candidate(s)${axisUsed ? " via " + axisUsed : ""}${needsManual ? " — NEEDS MANUAL" : ""}`);
      results[i] = { ...t, candidates };
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, worker));
  const needManual = results.filter((e) => !e.candidates.length).map((e) => e.serviceKey);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "candidates.json"), JSON.stringify(results, null, 2));
  console.log(`\nWrote ${results.length} targets → out/candidates.json`);
  if (needManual.length) console.log(`Awaiting manual art: ${needManual.join(", ")}`);
}

// ── review ──────────────────────────────────────────────────────
async function cmdReview() {
  const { runReview } = require("./src/review.js");
  await runReview();
}

// ── build ───────────────────────────────────────────────────────
async function detectLight(imagePath) {
  // Sample mean luminance of the bottom 45% (where the music sits). Light → dark text.
  const sharp = require("sharp");
  const meta = await sharp(imagePath).metadata();
  const top = Math.floor(meta.height * 0.55);
  const region = { left: 0, top, width: meta.width, height: meta.height - top };
  const { data, info } = await sharp(imagePath).extract(region).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i];
  const mean = sum / data.length;
  return mean > 175; // bright lower band → use the light-background treatment
}

function buildCaption(target, attribution) {
  const cfg = CFG();
  const lines = [];
  lines.push(target.occasion);
  lines.push(target.dateDisplay);
  lines.push("");
  for (const s of target.services) {
    lines.push(`${[s.time, s.serviceType].filter(Boolean).join(" — ")}`);
    for (const m of s.music) {
      const pieces = (m.pieces && m.pieces.length) ? m.pieces.map((p) => p.text) : [m.text];
      // drop the Plainsong sub-note like the poster; one piece per line.
      const clean = pieces.map((p) => p.replace(/\s+plainsong\b/i, "").trim());
      lines.push(`  ${m.label}: ${clean[0]}`);
      for (let i = 1; i < clean.length; i++) lines.push(`  ${" ".repeat(m.label.length + 1)} ${clean[i]}`);
    }
    lines.push("");
  }
  lines.push(`${cfg.church} · ${cfg.locationStrap}`);
  lines.push("");
  lines.push(`Artwork: ${attribution}`);
  if (cfg.usage) lines.push(`(Image used for non-commercial liturgical purposes with attribution.)`);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Downscale an image to a sensible embed size (the 2× canvas is 2160×2700) → JPEG data URI. */
async function embedImage(imagePath) {
  const sharp = require("sharp");
  const buf = await sharp(imagePath)
    .rotate()
    .resize({ width: 2200, height: 2750, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 84 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

/** Ensure a pick's image is on disk; download from fullUrl if needed. Returns abs path. */
async function ensureLocalImage(pick, key) {
  const { politeFetch } = require("./src/act-client.js");
  if (pick.imageFile && fs.existsSync(path.join(ROOT, pick.imageFile))) return path.join(ROOT, pick.imageFile);
  if (pick.localFile && fs.existsSync(pick.localFile)) return pick.localFile;
  fs.mkdirSync(path.join(ROOT, "cache", "images"), { recursive: true });
  const ext = (pick.mime || "").includes("png") ? "png" : "jpg";
  const rel = path.join("cache", "images", `${key}.${ext}`);
  const buf = Buffer.from(await (await politeFetch(pick.fullUrl)).arrayBuffer());
  fs.writeFileSync(path.join(ROOT, rel), buf);
  return path.join(ROOT, rel);
}

/**
 * Resolve up to 2 DISTINCT image picks per target: any human-approved manifest entry first,
 * then the auto-sourced candidates. Each pick → { fullUrl|imageFile, mime, attribution, ... }.
 */
function resolvePicks(target, candidateEntry, manifestEntry, usedGlobal) {
  const picks = [];
  const seen = new Set();
  // A pick is identified by BOTH its file (imageFile/fullUrl) AND its artwork identity
  // (artist+title). It's a duplicate if EITHER has already been used — this catches both
  // different scans of one painting and the same file attributed to two artists.
  const idsOf = (p) => [p.imageFile, p.fullUrl, p.artworkKey].filter(Boolean);
  const isDup = (p) => idsOf(p).some((id) => seen.has(id) || (usedGlobal && usedGlobal.has(id)));
  const add = (p) => {
    if (picks.length >= 2 || isDup(p)) return;
    idsOf(p).forEach((id) => seen.add(id));
    picks.push(p);
  };
  if (manifestEntry && manifestEntry.imageFile) add(manifestEntry);
  for (const c of (candidateEntry && candidateEntry.candidates) || []) add(c);
  // mark chosen files+artworks as used so other posters can't repeat them
  if (usedGlobal) picks.forEach((p) => idsOf(p).forEach((id) => usedGlobal.add(id)));
  return picks;
}

async function cmdBuild(servicesFile) {
  requireInput(servicesFile, "services.json (run `parse` first)");
  const candPath = path.join(OUT, "candidates.json");
  requireInput(candPath, "candidates.json (run `images` first)");
  const { buildAllTargets } = require("./src/targets.js");
  const { compose } = require("./src/compose.js");
  const { renderHtmlToPng, closeBrowser } = require("./src/render.js");

  const manifestPath = path.join(ROOT, "cache", "manifest.json");
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : {};
  const candById = {};
  for (const e of JSON.parse(fs.readFileSync(candPath, "utf8"))) candById[e.serviceKey] = e;
  const dates = JSON.parse(fs.readFileSync(servicesFile, "utf8"));
  const targets = buildAllTargets(dates);

  fs.mkdirSync(OUT, { recursive: true });
  const built = [], skipped = [], noAlt = [], failed = [];
  const report = [];
  const usedGlobal = new Set();
  const LABELS = ["a", "b"];
  try {
    for (const t of targets) {
      const picks = resolvePicks(t, candById[t.serviceKey], manifest[t.serviceKey], usedGlobal);
      if (!picks.length) { skipped.push(t.serviceKey); continue; }
      if (picks.length < 2) noAlt.push(t.serviceKey);
      const variantTag = t.variant && t.variant !== "single" ? `-${t.variant}` : "";
      for (let i = 0; i < picks.length; i++) {
        // Output filename uses the ISO date (yyyy-mm-dd) so files sort chronologically.
        const outKey = `${t.date}${variantTag}-${LABELS[i]}`;
        try {
          const imagePath = await ensureLocalImage(picks[i], `${t.serviceKey}-${LABELS[i]}`);
          const imageDataUri = await embedImage(imagePath);
          const light = await detectLight(imagePath);
          const html = compose({
            occasion: t.occasion, dateDisplay: t.dateDisplay, services: t.services,
            imageDataUri, focal: t.focal || "center", light,
          });
          const r = await renderHtmlToPng(html, path.join(OUT, `${outKey}.png`));
          fs.writeFileSync(path.join(OUT, `${outKey}.caption.txt`), buildCaption(t, picks[i].attribution));
          console.log(`  ✓ ${outKey}.png  ${r.width}×${r.height}${light ? "  (light bg)" : ""}  — ${picks[i].title || picks[i].occasion || ""}`);
          built.push(outKey);
          report.push({
            outKey,
            date: t.date,
            occasion: t.occasion,
            variant: t.variant,
            source: picks[i].source,
            title: picks[i].title || picks[i].occasion || "",
            attribution: picks[i].attribution || "",
          });
        } catch (e) {
          // One bad image must not abort the whole run.
          console.log(`  ✖ ${outKey} failed: ${e.message}`);
          failed.push(outKey);
        }
      }
    }
  } finally {
    await closeBrowser();
  }
  console.log(`\nBuilt ${built.length} poster(s) across ${targets.length - skipped.length} target(s) → out/.`);
  if (noAlt.length) console.log(`Only one image available (no alternate): ${noAlt.join(", ")}`);
  if (skipped.length) console.log(`Skipped (need art): ${skipped.join(", ")}`);
  if (failed.length) console.log(`Failed to render (kept going): ${failed.join(", ")}`);
  fs.writeFileSync(path.join(OUT, "build-report.json"), JSON.stringify({ posters: report, skipped, failed, noAlt }, null, 2));
}

/** One spec → social post, caption, and A3 PDFs (exact size, and with 3mm bleed for a print shop). */
async function cmdSpecial(specFile) {
  requireInput(specFile, "special spec (JSON)");
  const sharp = require("sharp");
  const { expandSpec, placeArt, printPpi } = require("./src/special.js");
  const { compose } = require("./src/compose.js");
  const { renderHtmlToPng, closeBrowser } = require("./src/render.js");
  const { renderHtmlToPdf, a3Page } = require("./src/print.js");
  const spec = JSON.parse(fs.readFileSync(specFile, "utf8"));
  const key = path.basename(specFile, ".json");
  const target = expandSpec(spec, key);
  const imagePath = spec.art.path
    ? path.resolve(path.dirname(specFile), spec.art.path)
    : await require("./src/commons.js").fetchPainting(spec.art.file);
  requireInput(imagePath, "painting");
  const image = await sharp(imagePath).metadata();
  const check = (fit, height, what) => {
    if (fit.textBottom > Math.ceil(height) || fit.widestRight > 1016) {
      throw new Error(`The text runs past the margins of the ${what}: ${JSON.stringify(fit)}. Shorten the longest line.`);
    }
    if (fit.textTop < height * 0.4) console.warn(`  ! The text covers most of the ${what}. Consider listing less music.`);
  };

  fs.mkdirSync(OUT, { recursive: true });
  try {
    const art = placeArt(spec.art, image);
    if (art.zoom > 1.01) console.warn(`  ! Crop enlarged ${Math.round((art.zoom - 1) * 100)}%: that part of the painting is too shallow for the page.`);
    const r = await renderHtmlToPng(compose({ ...target, ...art, imagePath }), path.join(OUT, `${key}.png`));
    check(r.fit, 1350, "social post");
    console.log(`  ✓ ${key}.png  ${r.width}×${r.height}`);

    let caption = buildCaption(target, target.attribution);
    if (target.captionIntro) {
      const [head, date, ...rest] = caption.split("\n");
      caption = [head, date, "", target.captionIntro, ...rest].join("\n");
    }
    fs.writeFileSync(path.join(OUT, `${key}.caption.txt`), caption);
    console.log(`  ✓ ${key}.caption.txt`);

    const place = placeArt(spec.art, image, a3Page(3)); // same picture on both sheets
    for (const [suffix, bleedMm] of [["a3", 0], ["a3-bleed", 3]]) {
      const page = a3Page(bleedMm);
      const fit = await renderHtmlToPdf(compose({ ...target, ...place, imagePath, page }),
        path.join(OUT, `${key}-${suffix}.pdf`), { bleedMm, title: `${target.occasion}, ${target.dateDisplay}` });
      check(fit, page.height, "A3 poster");
      console.log(`  ✓ ${key}-${suffix}.pdf  ${297 + 2 * bleedMm}×${420 + 2 * bleedMm}mm`);
    }
    const ppi = printPpi(spec.art, image.width, place.artSize);
    console.log(`  The painting prints at ${ppi} pixels per inch on A3${ppi < 110 ? " — soft: use a wider crop or a larger scan" : ""}.`);
  } finally {
    await closeBrowser();
  }
}

/** Find a painting (search words), or vet and fetch one ("File:…" or a Commons URL) and grid it for cropping. */
async function cmdArt(query) {
  if (!query) die('Usage: node index.js art "search words" | "File:Name on Commons.jpg"');
  const { commonsSearch, commonsFileInfo, isOutOfCopyright } = require("./src/act-client.js");
  const { commonsName, fetchPainting, drawGrid, drawOptions } = require("./src/commons.js");
  fs.mkdirSync(OUT, { recursive: true });
  if (!/^(File:|https?:)/i.test(query)) {
    const found = (await commonsSearch(query).catch((e) => {
      throw new Error(/429/.test(e.message) ? "Wikimedia Commons is limiting requests from this address. Try again in a few minutes." : e.message);
    })).slice(0, 12).map((c) => ({ ...c, file: commonsName(c.fullUrl) }));
    if (!found.length) return console.log("No public-domain paintings found. Try fewer or different words.");
    found.forEach((c, i) => console.log(`${String(i + 1).padStart(2)}  ${c.title} — ${c.artist || "artist not given"}, ${c.width}×${c.height}\n    File:${c.file}`));
    await drawOptions(found, path.join(OUT, "art-options.jpg"));
    return console.log("\nPictures: out/art-options.jpg. Then: node index.js art \"File:…\"");
  }
  const file = commonsName(query);
  const info = await commonsFileInfo(`File:${file}`);
  if (!info) die(`Could not read the licence of "${file}" on Wikimedia Commons. Check the name, or try again in a few minutes.`);
  if (!isOutOfCopyright(info.licence)) die(`"${file}" is not public domain or CC0 (Commons says "${info.licence}"). Choose another.`);
  await drawGrid(await fetchPainting(file), path.join(OUT, "art-grid.jpg"));
  console.log(`Commons lists it as: ${info.title} — ${info.artist || "artist not given"}, ${info.width}×${info.height}, ${info.licence}`);
  console.log("Read the crop off out/art-grid.jpg, and write the credit yourself (artist, title, date, gallery):\n");
  console.log(`  "art": ${JSON.stringify({ file, scanWidth: info.width, licence: info.licence, credit: "", crop: { left: 0, top: 0, width: 1 } }, null, 2).replace(/\n/g, "\n  ")}`);
}

// ── auto (unattended: parse → images → build, no review) ────────
function validateMusicList() {
  const listFile = path.join(ROOT, "samples", "music-list.html");
  if (!fs.existsSync(listFile)) {
    die(`No music list found at samples/music-list.html.\nPlace the St Barnabas music list HTML there before running auto.`);
  }
  const html = fs.readFileSync(listFile, "utf8");
  if (!/<article[^>]+class="[^"]*service/i.test(html)) {
    die(
      `samples/music-list.html does not look like a valid St Barnabas music list.\n` +
      `Expected <article class="service"> blocks — got ${html.length} bytes of unrecognised HTML.\n` +
      `Check that you uploaded the correct file.`
    );
  }
}

async function runAuto({ parse, images, build, servicesFile }) {
  await parse(servicesFile);
  await images(servicesFile);
  await build(servicesFile);
}

// ── dispatch ────────────────────────────────────────────────────
async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const servicesDefault = path.join(OUT, "services.json");
  try {
    switch (cmd) {
      case "parse":  return cmdParse(arg ? path.resolve(arg) : servicesDefault);
      case "images": return await cmdImages(arg ? path.resolve(arg) : servicesDefault);
      case "review": return await cmdReview();
      case "build":  return await cmdBuild(arg ? path.resolve(arg) : servicesDefault);
      case "special":
        if (!arg) die("Usage: node index.js special <specials/spec.json>");
        return await cmdSpecial(path.resolve(arg));
      case "art":
        return await cmdArt(arg);
      case "auto":
        validateMusicList();
        return await runAuto({ parse: cmdParse, images: cmdImages, build: cmdBuild, servicesFile: servicesDefault });
      default:
        console.log("Usage: node index.js <parse|images|review|build|auto|art|special> [out/services.json | spec.json | search words]");
        process.exit(cmd ? 1 : 0);
    }
  } catch (e) {
    const proxied = process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY && /fetch failed/.test(e.message);
    die(e.message + (proxied ? " — this machine uses a proxy: run the command again with NODE_USE_ENV_PROXY=1 in front." : ""));
  }
}

// Only run the CLI when invoked directly (so tests can require this file safely).
if (require.main === module) {
  main();
}

module.exports = { runAuto, validateMusicList };
