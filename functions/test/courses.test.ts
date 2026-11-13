// Course exams: only paid students sit them, answers are marked against the
// private answer key, attempts are limited, and a pass issues one certificate
// that belongs to that student. Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";

const fft = functionsTest();
let db: Firestore;

const COURSE = "course_exam";
const EXPERT = "course_expert";

/**
 * @param {string} uid The student.
 * @param {Record<string, number | string>} answers Their answers by question id.
 * @param {string} courseId The course.
 * @return {Promise<unknown>} The callable's result.
 */
function sit(uid: string, answers: Record<string, number | string>, courseId = COURSE) {
  return fft.wrap(fns.submitCourseExam as never)({data: {courseId, answers}, auth: {uid, token: {}}} as never) as Promise<unknown>;
}

/**
 * A paid enrollment, as the course payment functions write it.
 * @param {string} uid The student.
 * @param {object} extra Fields already on it.
 * @param {string} courseId The course.
 */
async function enrolled(uid: string, extra: object = {}, courseId = COURSE) {
  await db.collection("users").doc(uid).set({firstName: uid, email: `${uid}@example.com`, role: "client"});
  await db.collection("courseEnrollments").doc(`${uid}_${courseId}`).set({
    userId: uid, courseId, providerId: EXPERT, paymentStatus: "paid", examAttempts: [], passed: false, ...extra,
  });
}

/**
 * @param {string} uid The student.
 * @param {string} courseId The course.
 * @return {Promise<FirebaseFirestore.DocumentData>} Their enrollment.
 */
async function enrollment(uid: string, courseId = COURSE) {
  return (await db.collection("courseEnrollments").doc(`${uid}_${courseId}`).get()).data() || {};
}

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await db.collection("users").doc(EXPERT).set({firstName: "Eze", role: "provider"});
  // The public course document carries no correct answers; the key is separate.
  await db.collection("courses").doc(COURSE).set({
    providerId: EXPERT, status: "published", title: "Contract Law", price: 5000,
    examConfig: {
      questions: [
        {id: "q1", type: "multiple_choice", question: "A?", options: ["x", "y"]},
        {id: "q2", type: "multiple_choice", question: "B?", options: ["x", "y"]},
      ],
      passingScorePercentage: 50, maxAttempts: 2,
    },
  });
  await db.collection("courseAnswerKeys").doc(COURSE).set({providerId: EXPERT, questions: [{id: "q1", correctOptionIndex: 1}, {id: "q2", correctOptionIndex: 0}]});
  await db.collection("courses").doc("course_essay").set({
    providerId: EXPERT, status: "published", title: "Legal Writing", price: 5000,
    examConfig: {questions: [{id: "e1", type: "open_ended", question: "Discuss."}], passingScorePercentage: 50},
  });
});

after(async () => {
  fft.cleanup();
  await db?.terminate();
});

describe("course exams", () => {
  it("refuses a student without a paid enrollment", async () => {
    await assert.rejects(sit("stu_none", {q1: 1, q2: 0}), /enrolled|Enrollment/);
    await db.collection("courseEnrollments").doc(`stu_unpaid_${COURSE}`).set({userId: "stu_unpaid", courseId: COURSE, paymentStatus: "unpaid"});
    await assert.rejects(sit("stu_unpaid", {q1: 1, q2: 0}), /paid enrollment/);
  });

  it("marks against the private key and issues one certificate in the student's name", async () => {
    await enrolled("stu_pass");
    await sit("stu_pass", {q1: 1, q2: 0});
    const e = await enrollment("stu_pass");
    assert.equal(e.passed, true);
    assert.ok(e.certificateId);
    const cert = (await db.collection("certificates").doc(e.certificateId).get()).data();
    assert.equal(cert?.userId, "stu_pass");
    assert.equal(cert?.courseId, COURSE);
  });

  it("fails wrong answers without a certificate, and stops at the attempt limit", async () => {
    await enrolled("stu_fail");
    await sit("stu_fail", {q1: 0, q2: 1});
    const e = await enrollment("stu_fail");
    assert.equal(e.passed, false);
    assert.equal(e.certificateId ?? null, null);
    await sit("stu_fail", {q1: 0, q2: 1});
    await assert.rejects(sit("stu_fail", {q1: 1, q2: 0}), /maximum allowed attempts/);
  });

  it("doesn't count answers sent as something other than an option number", async () => {
    await enrolled("stu_junk");
    await sit("stu_junk", {q1: "one", q2: "zero"});
    assert.equal((await enrollment("stu_junk")).passed, false);
  });

  it("leaves a written exam for the expert to grade instead of passing it automatically", async () => {
    await enrolled("stu_essay", {}, "course_essay");
    await sit("stu_essay", {e1: "A long answer"}, "course_essay");
    const e = await enrollment("stu_essay", "course_essay");
    assert.equal(e.passed, false);
    assert.equal(e.certificateId ?? null, null);
  });

  it("never changes another student's certificate, even if their id is on this enrollment", async () => {
    await db.collection("certificates").doc("EB-CERT-2026-VICTIM").set({userId: "stu_victim", courseId: COURSE, finalGrade: 60});
    // What an enrollment looked like when a student could create it with planted fields.
    await enrolled("stu_planter", {certificateId: "EB-CERT-2026-VICTIM", finalGradePercentage: 0});
    await sit("stu_planter", {q1: 1, q2: 0});
    assert.equal((await db.collection("certificates").doc("EB-CERT-2026-VICTIM").get()).data()?.finalGrade, 60);
  });
});

describe("expert grading, disputes and certificates", () => {
  /**
   * Call a callable as a user, optionally an admin.
   * @param {unknown} fn The callable.
   * @param {string} uid The caller.
   * @param {object} data The request data.
   * @param {boolean} isAdmin Whether the caller has the admin claim.
   * @return {Promise<unknown>} The result.
   */
  function call(fn: unknown, uid: string, data: object, isAdmin = false) {
    return fft.wrap(fn as never)({data, auth: {uid, token: isAdmin ? {admin: true} : {}}} as never) as Promise<unknown>;
  }
  const grade = (uid: string, student: string, score: unknown, isAdmin = false) =>
    call(fns.gradeStudentCourseExam, uid, {enrollmentId: `${student}_course_essay`, finalScorePercentage: score, feedback: "ok"}, isAdmin);
  const dispute = (student: string) =>
    call(fns.flagExamGradeDispute, student, {enrollmentId: `${student}_course_essay`, reason: "Question 1 was marked wrong", category: "marking"});
  const resolve = (student: string, resolution: string, overrideScorePercentage?: number) =>
    call(fns.resolveExamGradeDispute, "qa_admin", {enrollmentId: `${student}_course_essay`, resolution, overrideScorePercentage}, true);

  /**
   * A student who has sat the written exam, waiting for the expert to grade it.
   * @param {string} uid The student.
   */
  async function sat(uid: string) {
    await enrolled(uid, {}, "course_essay");
    await sit(uid, {e1: "My answer"}, "course_essay");
  }
  const cert = async (uid: string) => {
    const id = (await enrollment(uid, "course_essay")).certificateId;
    return id ? (await db.collection("certificates").doc(id).get()).data() : undefined;
  };

  it("the expert grades a written exam: a pass issues the certificate", async () => {
    await sat("gr_pass");
    await grade(EXPERT, "gr_pass", 80);
    const e = await enrollment("gr_pass", "course_essay");
    assert.equal(e.passed, true);
    assert.equal((await cert("gr_pass"))?.isValid, true);
    assert.match(e.certificateId, /^EB-CERT-\d{4}-[0-9A-Z]+-\d{4}$/);
  });

  it("refuses scores outside 0-100, someone else's course, and a student grading themselves", async () => {
    await sat("gr_bad");
    for (const score of [250, -5, "lots", null]) await assert.rejects(grade(EXPERT, "gr_bad", score), /0 to 100|Missing/);
    await assert.rejects(grade("other_expert", "gr_bad", 90), /Unauthorized/);
    // An author holding an enrollment in their own course (as one bought before that was blocked).
    await db.collection("courseEnrollments").doc(`${EXPERT}_course_essay`).set({
      userId: EXPERT, courseId: "course_essay", providerId: EXPERT, paymentStatus: "paid", examAttempts: [{attemptNumber: 1}],
    });
    await assert.rejects(grade(EXPERT, EXPERT, 100), /your own exam/);
  });

  it("re-grading below the pass mark revokes the certificate, and passing again reinstates it", async () => {
    await sat("gr_regrade");
    await grade(EXPERT, "gr_regrade", 80);
    await grade(EXPERT, "gr_regrade", 30);
    assert.equal((await enrollment("gr_regrade", "course_essay")).passed, false);
    assert.equal((await cert("gr_regrade"))?.isValid, false);
    await grade(EXPERT, "gr_regrade", 75);
    const c = await cert("gr_regrade");
    assert.equal(c?.isValid, true);
    assert.equal(c?.finalGrade, 75);
  });

  it("a passing re-grade never reinstates a certificate an admin revoked", async () => {
    await sat("gr_revoked");
    await grade(EXPERT, "gr_revoked", 80);
    const id = (await enrollment("gr_revoked", "course_essay")).certificateId;
    await call(fns.revokeCertificate, "qa_admin", {certificateId: id, reason: "Plagiarism"}, true);
    await assert.rejects(call(fns.revokeCertificate, EXPERT, {certificateId: id}), /Admin/);
    await grade(EXPERT, "gr_revoked", 90);
    assert.equal((await cert("gr_revoked"))?.isValid, false);
  });

  it("only a graded exam can be disputed, once at a time, and the expert can't re-grade during the review", async () => {
    await sat("gr_dispute");
    await assert.rejects(dispute("gr_dispute"), /graded/);
    await grade(EXPERT, "gr_dispute", 40);
    await dispute("gr_dispute");
    await assert.rejects(dispute("gr_dispute"), /already has an open dispute/);
    await assert.rejects(grade(EXPERT, "gr_dispute", 90), /admin is reviewing/);
    await call(fns.submitCourseDisputeRebuttal, EXPERT, {enrollmentId: "gr_dispute_course_essay", rebuttal: "Marked to the scheme"});
  });

  it("an admin override moves the grade and the certificate together", async () => {
    await sat("gr_override");
    await grade(EXPERT, "gr_override", 40);
    await dispute("gr_override");
    await assert.rejects(resolve("gr_override", "override", 140), /0 to 100/);
    await resolve("gr_override", "override", 85);
    assert.equal((await enrollment("gr_override", "course_essay")).passed, true);
    assert.equal((await cert("gr_override"))?.isValid, true);
    // A second dispute, overridden down: the certificate goes with the grade.
    await dispute("gr_override");
    await resolve("gr_override", "override", 20);
    assert.equal((await cert("gr_override"))?.isValid, false);
  });

  it("an author can't buy their own course by card either", async () => {
    await assert.rejects(
      call(fns.initializeCoursePayment, EXPERT, {courseId: COURSE, email: "e@example.com"}),
      /your own course/
    );
  });
});
