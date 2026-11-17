// Give repeated module, lesson and question ids in a course their own ids (BUG-051).
//
// The course wizard could save one click as two copies with the same id (`les_<time>`). Lesson
// progress (`completedLessonIds`, `currentLessonId`) and in-video answers (`inVideoAnswers`) are
// keyed by id, so finishing one copy also ticked off the other. This keeps the FIRST copy's id,
// so every student's progress and answers stay with the lesson/question they actually did, and
// gives each later copy a new unique id. Content and order are unchanged. If the course has a
// courseAnswerKeys doc, a renamed question gets a copy of its original's answer entry.
//
// Dry run by default: prints what it would change. Writes only with --apply, in a transaction
// that re-reads the course and stops if it changed since.
//
//   node functions/scripts/repair-course-duplicate-ids.cjs                 (scan every course)
//   node functions/scripts/repair-course-duplicate-ids.cjs <courseId> ...  (only these)
//   add --apply to write, --project <id> for another project (default: .firebaserc default)
//
// Needs credentials for the project, e.g. `gcloud auth application-default login`.
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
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
const apply = args.includes("--apply");
const only = args.filter((a) => !a.startsWith("--"));
process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
admin.initializeApp({projectId: project});
const db = admin.firestore();

const newId = (oldId) => `${String(oldId).split("_")[0] || "id"}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

/**
 * Work out the fixed modules for one course.
 * @param {object[]} modules The course's modules.
 * @return {{modules: object[], renames: {kind: string, where: string, from: string, to: string}[]}} The result.
 */
function fixModules(modules) {
  const seen = new Set();
  const renames = [];
  const unique = (kind, where, item) => {
    if (!item || item.id == null) return item;
    if (!seen.has(item.id)) {
      seen.add(item.id);
      return item;
    }
    const to = newId(item.id);
    seen.add(to);
    renames.push({kind, where, from: item.id, to});
    return {...item, id: to};
  };
  const fixed = (modules || []).map((m, mi) => {
    const mod = unique("module", `module ${mi + 1}`, m);
    return {
      ...mod,
      lessons: (mod.lessons || []).map((l, li) => {
        const lesson = unique("lesson", `module ${mi + 1}, lesson ${li + 1} "${l.title || ""}"`, l);
        return {
          ...lesson,
          inVideoQuestions: (lesson.inVideoQuestions || []).map((q, qi) =>
            unique("in-video question", `module ${mi + 1}, lesson ${li + 1}, question ${qi + 1}`, q)),
        };
      }),
      quizQuestions: (mod.quizQuestions || []).map((q, qi) => unique("quiz question", `module ${mi + 1}, quiz question ${qi + 1}`, q)),
    };
  });
  return {modules: fixed, renames};
}

/**
 * The answer-key doc with entries added for renamed questions, or null if nothing to add.
 * @param {object | undefined} key The courseAnswerKeys doc data.
 * @param {object[]} renames The renames.
 * @return {object | null} The updated fields.
 */
function fixAnswerKey(key, renames) {
  if (!key) return null;
  const update = {};
  for (const field of ["inVideoQuestions", "moduleQuizQuestions"]) {
    const list = Array.isArray(key[field]) ? [...key[field]] : null;
    if (!list) continue;
    let added = false;
    for (const r of renames.filter((x) => x.kind.endsWith("question"))) {
      const original = list.find((e) => e && e.id === r.from);
      if (original && !list.some((e) => e && e.id === r.to)) {
        list.push({...original, id: r.to});
        added = true;
      }
    }
    if (added) update[field] = list;
  }
  return Object.keys(update).length ? update : null;
}

(async () => {
  console.log(`Project: ${project} (${apply ? "APPLY" : "dry run"})`);
  const docs = only.length ?
    await Promise.all(only.map((id) => db.collection("courses").doc(id).get())) :
    (await db.collection("courses").get()).docs;
  let affected = 0;
  for (const snap of docs) {
    if (!snap.exists) {
      console.log(`${snap.id}: not found`);
      continue;
    }
    const course = snap.data();
    const {modules, renames} = fixModules(course.modules);
    if (!renames.length) continue;
    affected++;
    console.log(`\n${snap.id} "${course.title || ""}" (${course.status || "?"}, provider ${course.providerId || "?"})`);
    for (const r of renames) console.log(`  ${r.kind} at ${r.where}: ${r.from} -> ${r.to}`);
    const keyRef = db.collection("courseAnswerKeys").doc(snap.id);
    const keyUpdate = fixAnswerKey((await keyRef.get()).data(), renames);
    if (keyUpdate) console.log(`  answer key: ${Object.keys(keyUpdate).join(", ")} get entries for the renamed questions`);
    if (!apply) continue;
    await db.runTransaction(async (t) => {
      const fresh = await t.get(snap.ref);
      if (JSON.stringify(fresh.data().modules) !== JSON.stringify(course.modules)) {
        throw new Error(`${snap.id} changed since it was read; run again`);
      }
      t.update(snap.ref, {modules, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
      if (keyUpdate) t.update(keyRef, keyUpdate);
    });
    console.log("  written");
  }
  console.log(`\n${affected} course(s) with repeated ids${apply ? " repaired" : " (dry run: nothing written; add --apply)"}`);
  process.exit(0);
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
