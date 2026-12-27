/**
 * star.js — the Epiphany star used as an accent on special posters: a flat, single-colour SVG
 * of eight concave rays, with a longer ray falling towards the scene.
 */
const n = (v) => +v.toFixed(2);

/** One ray at `deg` (0 = up, clockwise): tip at `len`, waist half-width `w` at radius `r`. */
function ray(deg, len, w, r) {
  const c = n(-(r + (len - r) * 0.26)); // control point: how quickly the ray narrows
  return `<path transform="rotate(${deg})" d="M0 0L${n(-w)} ${n(-r)}Q${n(-w * 0.2)} ${c} 0 ${n(-len)}`
    + `Q${n(w * 0.2)} ${c} ${n(w)} ${n(-r)}Z"/>`;
}

/** `size` = length of the upper and side rays; `fall` = length of the lower ray (px). */
function starSvg({ size = 70, fall = 140, colour = "#FFFFFF" } = {}) {
  const w = size * 0.076, r = size * 0.14;
  const diagonals = [45, 135, 225, 315].map((d) => ray(d, size * 0.46, w * 0.85, r));
  const cardinals = [[0, size], [90, size], [180, fall], [270, size]].map(([d, len]) => ray(d, len, w, r));
  return `<svg class="star" viewBox="${-size} ${-size} ${2 * size} ${size + fall}" fill="${colour}" `
    + `width="${2 * size}" height="${size + fall}" aria-hidden="true"><circle r="${n(r * 0.7)}"/>${diagonals.concat(cardinals).join("")}</svg>`;
}

module.exports = { starSvg };
