// Re-compress public pictures uploaded before in-app compression existed (2026-11-12), the same
// way the apps now compress before upload (lib/compress-image.ts: longest side 1600 px, WebP,
// quality 0.82), and point the documents that show them at the smaller copy.
//
// Only pictures still referenced by a product, event, course or public profile, over 300 KB.
// The original file is kept (nothing is deleted), so a change can be undone by restoring the URL.
// Compression runs in headless Chrome through Playwright (already in the repo): no image library.
//
// Dry run by default: lists what it would change. Writes only with --apply.
//
//   cd e2e && node ../functions/scripts/recompress-public-images.cjs [--apply] [--project id]
//   (run from e2e/ so Playwright and firebase-admin resolve)
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const admin = require(require.resolve("firebase-admin", {paths: [process.cwd()]}));
const {chromium} = require(require.resolve("playwright", {paths: [process.cwd()]}));

const args = process.argv.slice(2);
const pi = args.indexOf("--project");
const project = pi >= 0 ? args.splice(pi, 2)[1] : JSON.parse(fs.readFileSync(path.join(__dirname, "../../.firebaserc"), "utf8")).projects.default;
const apply = args.includes("--apply");
process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
admin.initializeApp({projectId: project, storageBucket: `${project}.firebasestorage.app`});
const db = admin.firestore();
const bucket = admin.storage().bucket();

const FOLDERS = /^(products|events|courses|profile|public|covers)\//;
const MIN_BYTES = 300 * 1024;
const COLLECTIONS = ["products", "events", "courses", "publicProfiles"];

/** A Firebase download URL for a Storage object with the given token. */
const downloadUrl = (name, token) =>
  `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(name)}?alt=media&token=${token}`;

/** Replace every string containing `encodedName` (in nested values) with `url`. */
function replaceUrl(value, encodedName, url) {
  if (typeof value === "string") return value.includes(encodedName) ? url : value;
  if (Array.isArray(value)) return value.map((v) => replaceUrl(v, encodedName, url));
  if (value && typeof value === "object" && value.constructor === Object) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceUrl(v, encodedName, url)]));
  }
  return value;
}

(async () => {
  console.log(`Project: ${project} (${apply ? "APPLY" : "dry run"})`);
  const [files] = await bucket.getFiles();
  const candidates = files.filter((f) => FOLDERS.test(f.name) && /^image\/(jpeg|png|webp|heic|heif)$/.test(f.metadata.contentType || "") && Number(f.metadata.size) >= MIN_BYTES);
  // Which documents still show each candidate.
  const docs = [];
  for (const c of COLLECTIONS) for (const d of (await db.collection(c).get()).docs) docs.push(d);
  const work = [];
  for (const f of candidates) {
    const enc = encodeURIComponent(f.name);
    const users = docs.filter((d) => JSON.stringify(d.data()).includes(enc));
    if (users.length) work.push({file: f, enc, users});
  }
  console.log(`Large public pictures: ${candidates.length}; still shown: ${work.length}`);
  if (!work.length) return finish(0);

  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const w of work) {
    const [bytes] = await w.file.download();
    const out = await page.evaluate(async ({b64, type}) => {
      const blob = await (await fetch(`data:${type};base64,${b64}`)).blob();
      const bmp = await createImageBitmap(blob, {imageOrientation: "from-image"});
      const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bmp.width * scale);
      canvas.height = Math.round(bmp.height * scale);
      canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
      const webp = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.82));
      const buf = new Uint8Array(await webp.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return {b64: btoa(s), width: canvas.width, height: canvas.height, from: `${bmp.width}x${bmp.height}`};
    }, {b64: bytes.toString("base64"), type: w.file.metadata.contentType});
    const smaller = Buffer.from(out.b64, "base64");
    const newName = w.file.name.replace(/\.[a-z0-9]+$/i, "") + "_c.webp";
    console.log(`\n${w.file.name}\n  ${Math.round(bytes.length / 1e3)} kB ${out.from} → ${Math.round(smaller.length / 1e3)} kB ${out.width}x${out.height} WebP (${newName.split("/").pop()})`);
    for (const d of w.users) console.log(`  shown by ${d.ref.path}`);
    if (smaller.length >= bytes.length) {
      console.log("  skipped: no smaller");
      continue;
    }
    if (!apply) continue;
    const token = crypto.randomUUID();
    await bucket.file(newName).save(smaller, {contentType: "image/webp", metadata: {cacheControl: "public, max-age=31536000", metadata: {firebaseStorageDownloadTokens: token, recompressedFrom: w.file.name}}});
    const url = downloadUrl(newName, token);
    for (const d of w.users) {
      await db.runTransaction(async (t) => {
        const fresh = await t.get(d.ref);
        const data = fresh.data() || {};
        const update = {};
        for (const [k, v] of Object.entries(data)) {
          if (JSON.stringify(v).includes(w.enc)) update[k] = replaceUrl(v, w.enc, url);
        }
        if (Object.keys(update).length) t.update(d.ref, update);
      });
      console.log(`  updated ${d.ref.path}`);
    }
  }
  await browser.close();
  finish(0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(2);
});

function finish(code) {
  console.log(apply ? "\nDone." : "\nDry run: nothing written; add --apply.");
  process.exit(code);
}
