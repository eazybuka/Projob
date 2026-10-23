// Generates iPhone launch screens (apple-touch-startup-image). iOS ignores
// the manifest's background_color/icons and shows a blank white screen on
// launch unless it gets an exact-size image for the device, so this renders
// the static #app-splash (yellow badge + shopping bag + ring on #FAFAFA) once
// per iPhone screen size. Re-run with `node scripts/generate-ios-splash.mjs`
// after changing the splash, and keep the <link> tags in index.html in sync
// with DEVICES below.
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "public", "splash");
mkdirSync(outDir, { recursive: true });

const BG = "#FAFAFA"; // matches #app-splash and the manifest background_color

// RiShoppingBag3Fill (react-icons/ri), the same glyph BrandLoader renders.
const BAG_PATH =
  "M6.50488 2H17.5049C17.8196 2 18.116 2.14819 18.3049 2.4L21.0049 6V21C21.0049 21.5523 20.5572 22 20.0049 22H4.00488C3.4526 22 3.00488 21.5523 3.00488 21V6L5.70488 2.4C5.89374 2.14819 6.19013 2 6.50488 2ZM18.5049 6L17.0049 4H7.00488L5.50488 6H18.5049ZM9.00488 10H7.00488V12C7.00488 14.7614 9.24346 17 12.0049 17C14.7663 17 17.0049 14.7614 17.0049 12V10H15.0049V12C15.0049 13.6569 13.6617 15 12.0049 15C10.348 15 9.00488 13.6569 9.00488 12V10Z";

// Portrait CSS size and pixel ratio of each iPhone screen class.
const DEVICES = [
  { w: 440, h: 956, dpr: 3 }, // 16 Pro Max, 17 Pro Max
  { w: 430, h: 932, dpr: 3 }, // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  { w: 428, h: 926, dpr: 3 }, // 12/13 Pro Max, 14 Plus
  { w: 420, h: 912, dpr: 3 }, // Air
  { w: 414, h: 896, dpr: 3 }, // XS Max, 11 Pro Max
  { w: 414, h: 896, dpr: 2 }, // XR, 11
  { w: 414, h: 736, dpr: 3 }, // 6/7/8 Plus
  { w: 402, h: 874, dpr: 3 }, // 16 Pro, 17, 17 Pro
  { w: 393, h: 852, dpr: 3 }, // 14 Pro, 15, 15 Pro, 16
  { w: 390, h: 844, dpr: 3 }, // 12, 13, 14, 12/13 Pro, 16e
  { w: 375, h: 812, dpr: 3 }, // X, XS, 11 Pro, 12/13 mini
  { w: 375, h: 667, dpr: 2 }, // 6/7/8, SE 2nd/3rd gen
];

// Same geometry as the #app-splash CSS (in CSS px), scaled by the device's
// pixel ratio and centred on the screen.
const splashSvg = ({ w, h, dpr }) => {
  const W = w * dpr;
  const H = h * dpr;
  const cx = W / 2;
  const cy = H / 2;
  const s = dpr;
  const badge = 80 * s;
  const glyph = 40 * s;
  return `
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="badge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFDB58"/>
      <stop offset="0.5" stop-color="#fbbf24"/>
      <stop offset="1" stop-color="#eab308"/>
    </linearGradient>
    <filter id="blur" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="${12 * s}"/></filter>
  </defs>
  <rect width="${W}" height="${H}" fill="${BG}"/>
  <circle cx="${cx}" cy="${cy}" r="${48 * s}" fill="rgba(251,191,36,.25)" filter="url(#blur)"/>
  <circle cx="${cx}" cy="${cy}" r="${55 * s}" fill="none" stroke="rgba(251,191,36,.4)" stroke-width="${2 * s}"/>
  <path d="M ${cx - 55 * s} ${cy} A ${55 * s} ${55 * s} 0 0 1 ${cx} ${cy - 55 * s}" fill="none" stroke="#f59e0b" stroke-width="${2 * s}" stroke-linecap="round"/>
  <circle cx="${cx}" cy="${cy}" r="${61 * s}" fill="none" stroke="rgba(253,230,138,.5)" stroke-width="${1 * s}"/>
  <rect x="${cx - badge / 2}" y="${cy - badge / 2}" width="${badge}" height="${badge}" rx="${16 * s}" fill="url(#badge)"/>
  <g transform="translate(${cx - glyph / 2} ${cy - glyph / 2}) scale(${glyph / 24})">
    <path d="${BAG_PATH}" fill="#030712"/>
  </g>
</svg>`;
};

for (const { w, h, dpr } of DEVICES) {
  const file = `iphone-${w * dpr}x${h * dpr}.png`;
  await sharp(Buffer.from(splashSvg({ w, h, dpr }))).png({ compressionLevel: 9 }).toFile(join(outDir, file));
  // Paste these into index.html's <head> when DEVICES changes.
  console.log(
    `<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)" href="/splash/${file}" />`
  );
}
