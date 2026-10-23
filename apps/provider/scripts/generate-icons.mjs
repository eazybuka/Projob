// Generates the PWA icon set from an inline SVG shopping-bag mark into public/icons/.
// Run with: node scripts/generate-icons.mjs
//
// EazyBuka Provider icons: mustard shopping bag on navy #233047. Keep the same
// filenames/sizes so the manifest and index.html keep working.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = join(__dirname, '..', 'public', 'icons')

const NAVY = '#233047'
const MUSTARD = '#FFDB58'

// Shopping bag drawn in a 100x100 box: body, handle, and two handle holes.
const bagGlyph = `
  <path d="M27 38 H73 L80 82 H20 Z" fill="${MUSTARD}" stroke="${MUSTARD}" stroke-width="8" stroke-linejoin="round"/>
  <path d="M38 47 V33 a12 10 0 0 1 24 0 V47" fill="none" stroke="${MUSTARD}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="38" cy="50" r="4" fill="${NAVY}"/>
  <circle cx="62" cy="50" r="4" fill="${NAVY}"/>`

// Centres the bag so it spans `ratio` of the canvas.
const bag = (size, ratio) => {
  const scale = (size * ratio) / 100
  const offset = (size - 100 * scale) / 2
  return `<g transform="translate(${offset} ${offset}) scale(${scale})">${bagGlyph}</g>`
}

// "any" icon: bag fills most of the canvas.
const iconSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${Math.round(size * 0.18)}" fill="${NAVY}"/>
  ${bag(size, 0.7)}
</svg>`

// Maskable icon: same art but with ~20% safe-zone padding so it survives the
// circular/rounded mask Android applies. Full-bleed navy background.
const maskableSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${NAVY}"/>
  ${bag(size, 0.5)}
</svg>`

const targets = [
  { file: 'pwa-192x192.png', svg: iconSvg(192), size: 192 },
  { file: 'pwa-512x512.png', svg: iconSvg(512), size: 512 },
  { file: 'maskable-512x512.png', svg: maskableSvg(512), size: 512 },
  { file: 'apple-touch-icon.png', svg: iconSvg(180), size: 180 },
  { file: 'favicon-64x64.png', svg: iconSvg(64), size: 64 },
]

await mkdir(outDir, { recursive: true })
for (const t of targets) {
  await sharp(Buffer.from(t.svg))
    .resize(t.size, t.size)
    .png()
    .toFile(join(outDir, t.file))
  console.log('✓', t.file)
}
console.log('Icons written to', outDir)
