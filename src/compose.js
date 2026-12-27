/**
 * compose.js — build a populated poster HTML string from a poster target + chosen image.
 *
 * A "poster target" is one renderable poster: a date (one or more services), a headline
 * occasion, and one image. Transferred-feast dates yield two targets (feast / liturgical);
 * ordinary dates yield one. Music is shown in FULL and prominently (user requirement).
 *
 * Fonts, the white logo mark, and the artwork are base64-embedded so Puppeteer's
 * setContent renders them with no external/base-URL dependency.
 */

const fs = require("fs");
const path = require("path");
const { starSvg } = require("./star.js");

const ROOT = process.cwd();
const TEMPLATE = path.join(ROOT, "templates", "poster.html");
const SPECIAL_TEMPLATE = path.join(ROOT, "templates", "special.html");

let _config = null;
function config() {
  if (!_config) _config = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));
  return _config;
}

const escapeHtml = (s) =>
  String(s || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function dataUri(file, mime) {
  const buf = fs.readFileSync(file);
  return `data:${mime};base64,${buf.toString("base64")}`;
}

/** Build the @font-face CSS with base64-embedded woff2 from assets/fonts/fonts.json. */
let _fontFaces = null;
function fontFaces() {
  if (_fontFaces) return _fontFaces;
  const manifestPath = path.join(ROOT, "assets", "fonts", "fonts.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error("assets/fonts/fonts.json missing — run the font fetch step first.");
  }
  const faces = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  _fontFaces = faces
    .map((f) => {
      const fmt = f.file.endsWith("woff2") ? "woff2" : "woff";
      const uri = dataUri(path.join(ROOT, f.file), `font/${fmt}`);
      return `@font-face{font-family:'${f.family}';font-style:${f.style};font-weight:${f.weight};`
        + `font-display:block;src:url(${uri}) format('${fmt}');}`;
    })
    .join("\n");
  return _fontFaces;
}

/**
 * Turn a parsed music-value html fragment into poster-clean html:
 * keep <em> italics, DROP the .sub note entirely (e.g. "Plainsong" beside a Psalm — never
 * shown on the poster), drop &nbsp; and any stray tags.
 */
function cleanValueHtml(html, text) {
  if (!html) return escapeHtml(text || "");
  let out = html;
  out = out.replace(/<span[^>]*class="sub"[^>]*>.*?<\/span>/gi, ""); // remove sub-notes (Plainsong etc.)
  out = out.replace(/<span[^>]*>(.*?)<\/span>/gi, "$1");
  out = out.replace(/&nbsp;/gi, " ");
  out = out.replace(/<(?!\/?em\b)[^>]*>/gi, ""); // keep only <em>
  return out.replace(/\s+/g, " ").replace(/\s+([.,;])/g, "$1").trim();
}

/** Build the music block HTML for the day's services. */
function musicHtml(services, { labels } = {}) {
  const wanted = labels || null; // null = all labels
  return services
    .map((svc) => {
      const head = [svc.time, svc.serviceType].filter(Boolean).join(" · ");
      const rows = svc.music
        .filter((m) => !wanted || wanted.includes(m.label))
        .map((m) => {
          const pieces = (m.pieces && m.pieces.length)
            ? m.pieces
            : [{ html: m.html, text: m.text }];
          const valueHtml = pieces
            .map((p) => `<div class="line">${cleanValueHtml(p.html, p.text)}</div>`)
            .join("");
          const isPsalm = /psalm/i.test(m.label);
          return `<div class="row${isPsalm ? " psalm" : ""}">`
            + `<div class="label">${escapeHtml(m.label)}</div>`
            + `<div class="value">${valueHtml}</div></div>`;
        })
        .join("\n");
      return `<div class="svc"><div class="svc-head">${escapeHtml(head)}</div>${rows}</div>`;
    })
    .join("\n");
}

/** Headings and composer/title rows for the special-service template. */
function piecesHtml(services) {
  return services
    .flatMap((svc) => svc.music)
    .map((m) => `<div class="heading">${escapeHtml(m.label)}</div>\n` + m.pieces
      .map((p) => `<div class="composer">${escapeHtml(p.composer)}</div>`
        + `<div class="title">${escapeHtml(p.title)}</div>`)
      .join("\n"))
    .join("\n");
}

/**
 * compose(target) → HTML string.
 * target: {
 *   occasion, dateDisplay, services[], imagePath, imageMime?, focal?, light?, musicLabels?
 * }
 */
function compose(target) {
  const cfg = config();
  const special = target.template === "special";
  const tpl = fs.readFileSync(special ? SPECIAL_TEMPLATE : TEMPLATE, "utf8");

  const occasion = target.occasion || "";
  const isShort = occasion.replace(/\s+/g, "").length <= 16;

  // Prefer a pre-made (downscaled) data URI from the caller; else embed the file directly.
  let imageCss = "none";
  if (target.imageDataUri) {
    imageCss = `url('${target.imageDataUri}')`;
  } else if (target.imagePath) {
    const imageMime = target.imageMime
      || (target.imagePath.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg");
    imageCss = `url('${dataUri(target.imagePath, imageMime)}')`;
  }

  // Light background → black mark (white would vanish); otherwise the white knockout.
  const logoName = target.light ? "logo-black.png" : "logo-white.png";
  let logoFile = path.join(ROOT, "assets", logoName);
  if (!fs.existsSync(logoFile)) logoFile = path.join(ROOT, "assets", "logo-white.png");
  const logoHtml = fs.existsSync(logoFile)
    ? `<img class="mark" src="${dataUri(logoFile, "image/png")}" alt="">`
    : "";

  const repl = {
    FONT_FACES: fontFaces(),
    TEXT_COLOUR: target.light ? "#2A1708" : (cfg.textColour || "#FFFFFF"),
    IMAGE_CSS: imageCss,
    FOCAL: target.focal || "center",
    LIGHT_CLASS: target.light ? "light" : "",
    LOGO_HTML: logoHtml,
    CHURCH: escapeHtml(cfg.church || ""),
    STRAP: escapeHtml(cfg.locationStrap || ""),
    OCCASION: escapeHtml(occasion),
    OCCASION_CLASS: isShort ? "caps" : "",
    DATELINE: escapeHtml(target.dateDisplay || ""),
    MUSIC_HTML: special ? "" : musicHtml(target.services, { labels: target.musicLabels }),
    NOTE_HTML: target.note ? `<div class="note">${escapeHtml(target.note)}</div>` : "",
    FOOTER_HTML: (cfg.staff && cfg.staff.length)
      ? `<div class="footer">${cfg.staff
          .map((s) => `<span class="fcredit"><span class="flabel">${escapeHtml(s.role)}</span>${escapeHtml(s.name)}</span>`)
          .join("")}</div>`
      : "",
  };

  if (special) {
    const lines = (a) => a.filter(Boolean).map((l) => `<span>${escapeHtml(l)}</span>`).join("");
    const lockup = dataUri(path.join(ROOT, "assets", "logo-lockup-white.png"), "image/png");
    // Page geometry: the social post by default; the A3 print poster overrides it.
    const page = { height: 1350, edge: 40, textTop: 651, bleed: 0, className: "", ...target.page };
    // Distances measured from the top of the trimmed page; the art layers start `bleed` px above it.
    const at = (px) => `calc(${px}px + var(--b))`;
    // --shift (set by the template's __fit) keeps the lower tone and veil in step with the top of the text.
    const low = (px) => `calc(${px}px + var(--b) + var(--shift))`;
    const stops = (list, y) => list.map(([px, a]) => `rgba(0,0,0,${a}) ${y(px)}`).join(", ");
    Object.assign(repl, {
      PAGE_H: page.height, BLEED: page.bleed, EDGE: page.edge, TEXT_TOP: page.textTop, PAGE_CLASS: page.className,
      FOCAL: (target.focal || "center").replace(/-?[\d.]+(?=px)/g, "calc($&").replace(/px/g, "px + var(--b))"),
      TONE_STOPS: [
        stops([[0, 0.92]], () => "0"),
        stops([[110, 0.86], [180, 0.48], [235, 0.14], [290, 0]], (px) => `calc(${px}px + var(--top))`),
        stops([[490, 0], [540, 0.10], [605, 0.42], [670, 0.84], [725, 1]], low),
      ].join(", "),
      LOGO_HTML: `<img class="lockup" src="${lockup}" alt="${escapeHtml(cfg.church)}">`,
      // The lockup carries no address, so the special poster sets it in full, one part per line.
      ADDRESS_HTML: lines(target.address || cfg.addressLines || [cfg.locationStrap || ""]),
      OCCASION_LINES: lines(target.occasionLines || [occasion]),
      WHEN_HTML: lines(target.when || [target.dateDisplay, target.services[0].time]),
      STANDFIRST: escapeHtml(target.standfirst || ""),
      PIECES_HTML: piecesHtml(target.services),
      STAR_HTML: target.star ? starSvg(target.star) : "",
      STAR_SIZE: (target.star && target.star.size) || 70,
      FIELD: target.field || "#24150F", // flat veil behind the small type
      TONE: target.tone || "#7A5E4E",   // multiply tone: the lightest anything behind text can be
      QUIET: target.quiet || "#E9CA86", // gold, from the halos
      STANDFIRST_COLOUR: target.standfirstColour || target.quiet || "#E9CA86",
      // focus {x, y, rx, ry, strength}: ellipse (px) left in full light while the rest is toned down.
      // lift {x, y, rx, ry, amount}: ellipse (px) brightened by `amount` (1 = unchanged), fading to nothing at its edge.
      LIFT_HTML: target.lift ? '<div class="lift"></div>' : "",
      LIFT_AMOUNT: target.lift ? target.lift.amount : 1,
      LIFT_MASK: target.lift
        ? `radial-gradient(${target.lift.rx}px ${target.lift.ry}px at ${at(target.lift.x)} ${at(target.lift.y)}, #000 45%, rgba(0,0,0,0.5) 72%, transparent 100%)`
        : "none",
      LIGHT_HTML: target.focus ? '<div class="light"></div>' : "",
      FOCUS_MASK: target.focus
        ? `radial-gradient(${target.focus.rx}px ${target.focus.ry}px at ${at(target.focus.x)} ${at(target.focus.y)}, transparent 45%, rgba(0,0,0,${target.focus.strength}) 100%)`
        : "none",
      // Strongest where the music list starts, so that no detail of the painting shows through it.
      VEIL_STOPS: stops([[540, 0], [690, 0.34], [860, 0.52], [985, 0.97], [1070, 0.97], [1160, 0.86]], low),
      ART_SIZE: target.artSize || "cover",
    });
  }

  return tpl.replace(/{{(\w+)}}/g, (_, k) => (k in repl ? repl[k] : ""));
}

module.exports = { compose, fontFaces, cleanValueHtml };
