// Firebase Admin for one-off scripts. Prefers your gcloud sign-in
// (`gcloud auth application-default login`), so no service-account key file has to
// exist on disk; a key at functions/secrete_key.json is still used if present (never
// commit one: two keys were committed in the past and must stay revoked).
const fs = require("fs");
const path = require("path");
const admin = require("firebase-admin");

/**
 * Initialise and return firebase-admin for the project in .firebaserc (or --project / GCLOUD_PROJECT).
 * @return {typeof admin} The initialised admin SDK.
 */
function adminApp() {
  if (admin.apps.length) return admin;
  const keyFile = path.join(__dirname, "../secrete_key.json");
  if (fs.existsSync(keyFile)) {
    admin.initializeApp({credential: admin.credential.cert(require(keyFile))});
    return admin;
  }
  const i = process.argv.indexOf("--project");
  const project = (i !== -1 && process.argv[i + 1]) || process.env.GCLOUD_PROJECT ||
    JSON.parse(fs.readFileSync(path.join(__dirname, "../../.firebaserc"), "utf8")).projects.default;
  // Personal sign-ins have no quota project; the Auth API needs one.
  process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
  admin.initializeApp({projectId: project});
  return admin;
}

module.exports = {adminApp};
