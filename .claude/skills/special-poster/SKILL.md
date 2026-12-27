---
name: special-poster
description: Make a special-service social media post and A3 poster for St Barnabas (carol services, Candlemas, patronal festival, concerts and other one-offs) from a service booklet or a few details. Use whenever someone asks for a special post, poster or A3 version for a service that is not on the weekly music list.
---

# Special-service poster

One short spec makes the social post (2160×2700), its caption, and two A3 PDFs. The design is settled and lives in
`templates/special.html`. Change the spec, not the template, unless asked to change the design.

## Steps

1. **Read the booklet.** Take the wording, spelling and order of the music from it exactly. Booklets often leave out
   the date or time: ask, never guess. Ask only for what is missing, in one go, and carry on meanwhile.
2. **Choose the painting.** `node index.js art "subject painter"`, look at `out/art-options.jpg`, then
   `node index.js art "File:…"`. Pick one whose main figures sit together in a portrait-shaped area, with calmer
   space beneath. If Commons is limiting requests, wait a few minutes. Never skip the licence check.
3. **Read the crop off `out/art-grid.jpg`.** The visible height, as a fraction of the painting, is
   `1.25 × width × (image width ÷ image height)`. Text covers the lower half, so put the faces between a fifth and
   under half of the way down that area, clear of the logo (top left).
4. **Write `specials/<name>-<year>.json`**, copying `specials/epiphany-carols-2027.json`. Fields are in the README.
5. **Build:** `node index.js special specials/<name>-<year>.json`. It takes about 15 seconds.
6. **Look at the results** before sending: `out/<name>.png`, and the A3 page with
   `pdftoppm -r 60 -png out/<name>-a3.pdf <scratch file>`. Check that no face is under the logo, star or title, and
   compare every name and title with the booklet. If the painting looks wrong, adjust `crop` and rebuild.
7. **Send** the PNG, the caption and both PDFs. Say what the booklet left open and what you assumed.

In a cloud session, first run `PUPPETEER_SKIP_DOWNLOAD=1 npm install` (Chromium is already there), and put
`NODE_USE_ENV_PROXY=1` before `node` so that downloads work. The environment must allow `commons.wikimedia.org`,
`upload.wikimedia.org` and `thumb.wikimedia.org`.

## House decisions

The Director of Music settled these for Epiphany Carols 2027. Start from them; what is asked for now comes first.

- List what the choir sings, plainsong included, in service order under "Choir". Leave out hymns and voluntaries.
- Nothing extra on the poster: no "With the blessing" line, no refreshments. Those can go in the caption.
- The painting fills the whole poster and stays bright. No red cast.
- The full church logo top left. The star is for Epiphany only: flat white, no gradient.
- White for the title, date and pieces; gold for the subtitle, composers, address and roles.
- If someone other than the choir sings a listed piece (a cantor, say), point it out when you send the poster.
- The artwork credit goes in the caption, not on the image.
