// Generates EasyBuka PWA icons (branded placeholder: "EB" monogram on the
// brand yellow #FFDB58). Re-run with `node scripts/generate-pwa-icons.mjs`
// after replacing the SVG below with a real logo.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "public", "icons");
mkdirSync(outDir, { recursive: true });

const BG = "#FFDB58"; // EasyBuka brand yellow
const FG = "#1F2937"; // slate-800

// Full-bleed square so it renders correctly for `any`, maskable, and Apple
// (which applies its own rounding and dislikes transparency). `fontSize`
// controls the safe-zone padding: smaller text = more margin for maskable.
const monogramSvg = (fontSize) => `
<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <rect width="512" height="512" fill="${BG}"/>
  <text x="256" y="256" text-anchor="middle" dominant-baseline="central"
        font-family="Arial, Helvetica, sans-serif" font-weight="700"
        font-size="${fontSize}" fill="${FG}">EB</text>
</svg>`;

const ANY = monogramSvg(240);        // fills most of the tile
const MASKABLE = monogramSvg(168);   // pulled into the ~80% safe zone

async function render(svg, size, file) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(join(outDir, file));
  console.log("wrote icons/" + file);
}

await render(ANY, 192, "pwa-192x192.png");
await render(ANY, 512, "pwa-512x512.png");
await render(MASKABLE, 512, "maskable-512x512.png");
await render(ANY, 180, "apple-touch-icon.png");
await render(ANY, 64, "favicon-64x64.png");
