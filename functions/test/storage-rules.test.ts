// storage.rules tests: who may upload, read and delete which files, and the
// type and size limits. Run with `npm run test:rules` (Storage emulator,
// loaded with the real ../storage.rules). Talks to the emulator's Firebase
// REST API with unsigned emulator tokens, like rules.test.ts.
//
// Users: S owns the files under their uid, O is any other signed-in user,
// A is an admin (custom claim), null is signed out.
import {describe, it} from "node:test";
import assert from "node:assert/strict";

const PROJECT = "demo-easybuka-rules";
const BUCKET = `${PROJECT}.appspot.com`;
const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:9299";
const base = `http://${host}/v0/b/${BUCKET}/o`;

type Who = "S" | "O" | "A" | null;

/**
 * @param {object} o Any JSON value.
 * @return {string} It, base64url-encoded.
 */
function b64(o: object): string {
  return Buffer.from(JSON.stringify(o)).toString("base64url");
}

/**
 * An unsigned ID token the emulator accepts.
 * @param {string} uid The user.
 * @return {string} The token.
 */
function token(uid: string): string {
  const now = Math.floor(Date.now() / 1000);
  return `${b64({alg: "none", typ: "JWT"})}.${b64({
    sub: uid, user_id: uid, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`,
    iat: now, exp: now + 3600, auth_time: now, firebase: {sign_in_provider: "password"},
    ...(uid === "A" ? {admin: true} : {}),
  })}.`;
}

/**
 * @param {Who} who Who is asking.
 * @return {Record<string, string>} The auth header, if signed in.
 */
function auth(who: Who): Record<string, string> {
  return who ? {Authorization: `Bearer ${token(who)}`} : {};
}

const MB = 1024 * 1024;

/**
 * Upload a file of `size` bytes the way the web SDK does (a multipart upload
 * whose metadata carries the content type the rules check).
 * @param {Who} who Uploader.
 * @param {string} path Object path.
 * @param {string} contentType Its type.
 * @param {number} size Bytes.
 * @return {Promise<number>} The HTTP status.
 */
async function upload(who: Who, path: string, contentType = "image/jpeg", size = 1024): Promise<number> {
  const boundary = "easybuka-storage-rules-test";
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=utf-8\r\n\r\n` +
      `${JSON.stringify({name: path, contentType})}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
    Buffer.alloc(size),
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const res = await fetch(`${base}?name=${encodeURIComponent(path)}`, {
    method: "POST",
    headers: {...auth(who), "X-Goog-Upload-Protocol": "multipart", "Content-Type": `multipart/related; boundary=${boundary}`},
    body,
  });
  await res.text();
  return res.status;
}

/**
 * @param {Who} who Reader.
 * @param {string} path Object path.
 * @return {Promise<number>} The HTTP status of reading its metadata.
 */
async function read(who: Who, path: string): Promise<number> {
  const res = await fetch(`${base}/${encodeURIComponent(path)}`, {headers: auth(who)});
  await res.text();
  return res.status;
}

/**
 * @param {Who} who Deleter.
 * @param {string} path Object path.
 * @return {Promise<number>} The HTTP status.
 */
async function del(who: Who, path: string): Promise<number> {
  const res = await fetch(`${base}/${encodeURIComponent(path)}`, {method: "DELETE", headers: auth(who)});
  await res.text();
  return res.status;
}

const OK = 200;
const OK_DELETE = 204;
const DENY = 403;

describe("profile photos", () => {
  it("only the owner uploads an image of at most 5MB; anyone reads it", async () => {
    assert.equal(await upload("S", "users/S/profile-photo"), OK);
    assert.equal(await read(null, "users/S/profile-photo"), OK);
    assert.equal(await upload("O", "users/S/profile-photo"), DENY);
    assert.equal(await upload(null, "users/S/profile-photo"), DENY);
    assert.equal(await upload("S", "users/S/profile-photo", "application/pdf"), DENY);
    assert.equal(await upload("S", "users/S/profile-photo", "text/html"), DENY);
    assert.equal(await upload("S", "users/S/profile-photo", "image/png", 5 * MB + 1), DENY);
    assert.equal(await del("O", "users/S/profile-photo"), DENY);
  });
});

describe("profile cover photos", () => {
  it("only the owner uploads an image of at most 5MB; anyone reads it", async () => {
    assert.equal(await upload("S", "users/S/profile-cover"), OK);
    assert.equal(await read(null, "users/S/profile-cover"), OK);
    assert.equal(await upload("O", "users/S/profile-cover"), DENY);
    assert.equal(await upload(null, "users/S/profile-cover"), DENY);
    assert.equal(await upload("S", "users/S/profile-cover", "application/pdf"), DENY);
    assert.equal(await upload("S", "users/S/profile-cover", "image/png", 5 * MB + 1), DENY);
    assert.equal(await del("O", "users/S/profile-cover"), DENY);
    assert.equal(await del("S", "users/S/profile-cover"), OK_DELETE);
  });
});

describe("verification documents", () => {
  it("accept images and PDFs up to 5MB from the owner, and stay private", async () => {
    for (const folder of ["verification", "kyc", "field-experts"]) {
      assert.equal(await upload("S", `${folder}/S/gov_id`, "application/pdf"), OK, folder);
      assert.equal(await upload("S", `${folder}/S/passport`, "image/png"), OK, folder);
      assert.equal(await upload("S", `${folder}/S/script`, "application/javascript"), DENY, folder);
      assert.equal(await upload("S", `${folder}/S/big`, "application/pdf", 5 * MB + 1), DENY, folder);
      assert.equal(await upload("O", `${folder}/S/forged`, "application/pdf"), DENY, folder);
      assert.equal(await read("O", `${folder}/S/gov_id`), DENY, folder);
      assert.equal(await read("S", `${folder}/S/gov_id`), OK, folder);
    }
    assert.equal(await read("A", "kyc/S/gov_id"), OK);
  });
});

describe("courses", () => {
  it("take videos and thumbnails from the owner", async () => {
    assert.equal(await upload("S", "courses/S/lessons/intro.mp4", "video/mp4"), OK);
    assert.equal(await upload("S", "courses/S/thumbnails/cover.jpg", "image/jpeg"), OK);
    assert.equal(await upload("S", "courses/S/thumbnails/huge.jpg", "image/jpeg", 6 * MB), DENY);
    assert.equal(await upload("S", "courses/S/notes.pdf", "application/pdf"), DENY);
    assert.equal(await upload("O", "courses/S/lessons/fake.mp4", "video/mp4"), DENY);
    assert.equal(await read(null, "courses/S/lessons/intro.mp4"), OK);
  });
});

describe("marketplace", () => {
  it("product photos are changed only by the seller whose folder it is", async () => {
    assert.equal(await upload("S", "products/S/drill.jpg"), OK);
    assert.equal(await read(null, "products/S/drill.jpg"), OK);
    assert.equal(await upload("O", "products/S/replaced.jpg"), DENY);
    assert.equal(await del("O", "products/S/drill.jpg"), DENY);
    assert.equal(await upload("S", "products/S/page.html", "text/html"), DENY);
    assert.equal(await del("S", "products/S/drill.jpg"), OK_DELETE);
  });

  it("review photos go under the buyer's uid and are public", async () => {
    assert.equal(await upload("S", "product_reviews/order1/S/photo.jpg"), OK);
    assert.equal(await read(null, "product_reviews/order1/S/photo.jpg"), OK);
    assert.equal(await upload("O", "product_reviews/order1/S/photo2.jpg"), DENY);
    assert.equal(await upload("S", "product_reviews/order1/photo.jpg"), DENY);
  });

  it("dispute photos are private to the buyer and admins, and only admins delete them", async () => {
    assert.equal(await upload("S", "product_disputes/order1/S/damage.jpg"), OK);
    assert.equal(await read("O", "product_disputes/order1/S/damage.jpg"), DENY);
    assert.equal(await read("A", "product_disputes/order1/S/damage.jpg"), OK);
    assert.equal(await del("S", "product_disputes/order1/S/damage.jpg"), DENY);
  });

  it("delivery photos go in the seller's own folder, read by them and admins", async () => {
    assert.equal(await upload("O", "product_delivery/order1/O/handover.jpg"), OK);
    assert.equal(await upload("S", "product_delivery/order1/O/fake.jpg"), DENY);
    assert.equal(await read("S", "product_delivery/order1/O/handover.jpg"), DENY);
    assert.equal(await read("A", "product_delivery/order1/O/handover.jpg"), OK);
    assert.equal(await del("O", "product_delivery/order1/O/handover.jpg"), DENY);
  });

  it("return photos go in the uploader's own folder (spec 0009 returns)", async () => {
    assert.equal(await upload("O", "product_returns/order1/O/cracked.jpg"), OK);
    assert.equal(await upload("S", "product_returns/order1/O/fake.jpg"), DENY);
    assert.equal(await read("A", "product_returns/order1/O/cracked.jpg"), OK);
    assert.equal(await del("O", "product_returns/order1/O/cracked.jpg"), DENY);
  });

  it("category images are admin only", async () => {
    assert.equal(await upload("S", "product-categories/tools.png", "image/png"), DENY);
    assert.equal(await upload("A", "product-categories/tools.png", "image/png"), OK);
  });
});

describe("order evidence photos", () => {
  it("are uploaded by whoever took them, up to 10MB, and only admins delete them", async () => {
    assert.equal(await upload("S", "orders/o1/provider/S/1.jpg", "image/jpeg", 9 * MB), OK);
    assert.equal(await upload("S", "orders/o1/provider/S/2.jpg", "image/jpeg", 11 * MB), DENY);
    assert.equal(await upload("O", "orders/o1/user/S/1.jpg"), DENY);
    assert.equal(await del("S", "orders/o1/provider/S/1.jpg"), DENY);
    assert.equal(await del("A", "orders/o1/provider/S/1.jpg"), OK_DELETE);
  });
});

describe("unknown folders", () => {
  it("are closed to everyone", async () => {
    assert.equal(await upload("S", "anything/S/file.jpg"), DENY);
    assert.equal(await upload("A", "anything/file.jpg"), DENY);
  });
});

describe("file types", () => {
  it("public image folders take photos, never SVG (which can carry script)", async () => {
    for (const type of ["image/jpeg", "image/png", "image/webp", "image/heic"]) {
      assert.equal(await upload("S", "users/S/profile-photo", type), OK, type);
    }
    assert.equal(await upload("S", "users/S/profile-photo", "image/svg+xml"), DENY);
    assert.equal(await upload("S", "products/S/evil.svg", "image/svg+xml"), DENY);
    assert.equal(await upload("S", "verification/S/id.svg", "image/svg+xml"), DENY);
    assert.equal(await upload("S", "verification/S/id.html", "text/html"), DENY);
    assert.equal(await upload("S", "verification/S/id.pdf", "application/pdf"), OK);
  });
});
