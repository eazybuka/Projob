#!/usr/bin/env node
// Give (or check, or remove) the `admin` custom claim on EazyBuka accounts.
//
// Admin access comes only from this claim: firestore.rules, storage.rules, Cloud Functions
// (verifyAdminAuth) and the admin app all check `token.admin === true`. Run this for every
// admin BEFORE deploying the rules/functions/admin app that dropped the hard-coded admin
// account, or that admin is locked out until it is run.
//
// Needs credentials for the project, e.g. `gcloud auth application-default login`, or
// GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key (never commit one).
//
//   node functions/scripts/grant-admin.cjs --check you@example.com
//   node functions/scripts/grant-admin.cjs you@example.com <uid> ...      (grant)
//   node functions/scripts/grant-admin.cjs --revoke former@example.com
//   add --project <id> to target another project (default: .firebaserc default)
//
// The person must sign out and back in (or wait up to an hour) for a new claim to apply.

const path = require("path");
const fs = require("fs");
const admin = require("firebase-admin");

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return null;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const project = flag("--project") || JSON.parse(fs.readFileSync(path.join(__dirname, "../../.firebaserc"), "utf8")).projects.default;
const mode = args.includes("--check") ? "check" : args.includes("--revoke") ? "revoke" : "grant";
const who = args.filter((a) => !a.startsWith("--"));

if (who.length === 0) {
  console.error("Usage: node functions/scripts/grant-admin.cjs [--check|--revoke] [--project id] <email or uid> ...");
  process.exit(1);
}

// Personal gcloud sign-ins (application-default login) have no quota project, and the Auth
// API refuses them without one; bill the calls to the project being changed.
process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
admin.initializeApp({projectId: project});

(async () => {
  console.log(`Project: ${project} (${mode})`);
  let failed = 0;
  let changed = 0;
  for (const id of who) {
    try {
      const user = id.includes("@") ? await admin.auth().getUserByEmail(id) : await admin.auth().getUser(id);
      const claims = user.customClaims || {};
      if (mode === "check") {
        console.log(`${user.email || user.uid} (${user.uid}): ${claims.admin === true ? "ADMIN" : "not an admin"}`);
        continue;
      }
      const next = {...claims};
      if (mode === "grant") next.admin = true;
      else delete next.admin;
      await admin.auth().setCustomUserClaims(user.uid, next);
      const ref = admin.firestore().collection("admins").doc(user.uid);
      if (mode === "grant") {
        await ref.set({email: user.email || null, grantedAt: admin.firestore.FieldValue.serverTimestamp(), grantedBy: "grant-admin.cjs"}, {merge: true});
      } else {
        await ref.delete();
      }
      changed++;
      console.log(`${mode === "grant" ? "Granted" : "Revoked"} admin: ${user.email || user.uid} (${user.uid})`);
    } catch (err) {
      failed++;
      console.error(`Could not ${mode} ${id}: ${err.message}`);
      if (/quota project/i.test(String(err.message))) {
        console.error(`Your sign-in has no quota project. Run: gcloud auth application-default set-quota-project ${project}`);
        break;
      }
      if (/Could not load the default credentials|failed to fetch a valid Google OAuth2 access token/i.test(String(err.message))) {
        console.error("No Google credentials on this machine. Either run `gcloud auth application-default login`,\n" +
          "or set GOOGLE_APPLICATION_CREDENTIALS to a service-account key file (see the comment at the top of this script).");
        break;
      }
    }
  }
  if (changed) console.log("They must sign out and back in for the change to apply.");
  process.exit(failed ? 1 : 0);
})();
