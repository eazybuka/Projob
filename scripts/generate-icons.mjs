// Generates the PWA icon set from an inline SVG monogram into public/icons/.
// Run with: node scripts/generate-icons.mjs
//
// These are branded PLACEHOLDER icons (navy #233047 "EB" monogram). Replace
// the generated PNGs with the real EasyBuka Provider logo when it's ready —
// keep the same filenames/sizes so the manifest and index.html keep working.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const outDir = join(__dirname, '..', 'public', 'icons')

const NAVY = '#233047'

// "any" icon: monogram fills most of the canvas.
const iconSvg = (size, safe = 0) => {
  const pad = Math.round(size * safe)
  const inner = size - pad * 2
  const fontSize = Math.round(inner * 0.5)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" rx="${Math.round(size * 0.18)}" fill="${NAVY}"/>
  <text x="50%" y="50%" dy="0.02em" text-anchor="middle" dominant-baseline="central"
    font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${fontSize}"
    fill="#FFFFFF">EB</text>
</svg>`
}

// Maskable icon: same art but with ~20% safe-zone padding so it survives the
// circular/rounded mask Android applies. Full-bleed navy background.
const maskableSvg = (size) => {
  const fontSize = Math.round(size * 0.36)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${NAVY}"/>
  <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central"
    font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${fontSize}"
    fill="#FFFFFF">EB</text>
</svg>`
}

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
