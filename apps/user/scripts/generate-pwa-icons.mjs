// Generates EazyBuka PWA icons (shopping-bag mark on the brand yellow
// #FFDB58). Re-run with `node scripts/generate-pwa-icons.mjs` after
// changing the SVG below.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "public", "icons");
mkdirSync(outDir, { recursive: true });

const BG = "#FFDB58"; // EazyBuka brand yellow
const FG = "#1F2937"; // slate-800

// Shopping bag drawn in a 100x100 box: body, handle, and two handle holes.
const bagGlyph = `
  <path d="M27 38 H73 L80 82 H20 Z" fill="${FG}" stroke="${FG}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M38 47 V33 a12 10 0 0 1 24 0 V47" fill="none" stroke="${FG}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="38" cy="50" r="4" fill="${BG}"/>
  <circle cx="62" cy="50" r="4" fill="${BG}"/>`;

// Full-bleed square so it renders correctly for `any`, maskable, and Apple
// (which applies its own rounding and dislikes transparency). `scale`
// controls the safe-zone padding: smaller bag = more margin for maskable.
const bagSvg = (scale) => {
  const offset = (512 - 100 * scale) / 2;
  return `
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" fill="${BG}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">${bagGlyph}</g>
</svg>`;
};

const ANY = bagSvg(3.6);        // fills most of the tile
const MASKABLE = bagSvg(2.6);   // pulled into the ~80% safe zone

async function render(svg, size, file) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(join(outDir, file));
  console.log("wrote icons/" + file);
}

await render(ANY, 192, "pwa-192x192.png");
await render(ANY, 512, "pwa-512x512.png");
await render(MASKABLE, 512, "maskable-512x512.png");
await render(ANY, 180, "apple-touch-icon.png");
await render(ANY, 64, "favicon-64x64.png");
