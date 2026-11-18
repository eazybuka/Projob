// Rendering queued emails and deciding what to do when a send fails.
// Pure, no emulator: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {renderUserEmail} from "../src/shared/email.js";
import {MAX_MAIL_ATTEMPTS, mailFailureAction} from "../src/mail-queue.js";

const email = {
  subject: "Withdrawal paid: ₦5,000",
  title: "Withdrawal paid",
  emoji: "🏦",
  paragraphs: ["₦5,000 has been paid to <your bank>."],
  details: [["Amount", "₦5,000"]] as Array<[string, string]>,
  cta: {label: "Open your wallet", path: "/wallet", app: "user" as const},
};

describe("renderUserEmail", () => {
  it("addresses the user by first name and escapes what they or we wrote", () => {
    const m = renderUserEmail({email: " ada@example.com ", firstName: "Ada <b>"}, email);
    assert.ok(m);
    assert.equal(m.to, "ada@example.com");
    assert.equal(m.subject, email.subject);
    assert.match(m.html, /Hi Ada,/);
    assert.match(m.html, /&lt;your bank&gt;/);
    assert.doesNotMatch(m.html, /<your bank>/);
    // Details are a summary table: the label in one cell, the value in the next.
    assert.match(m.html, />Amount<\/td><td[^>]*>₦5,000<\/td>/);
    assert.match(m.html, /href="[^"]+\/wallet"/);
  });

  it("falls back to 'there' without a name, and skips users without an email", () => {
    assert.match(renderUserEmail({email: "x@y.z"}, email)?.html || "", /Hi there,/);
    assert.equal(renderUserEmail({firstName: "Ada"}, email), null);
  });
});

describe("mailFailureAction", () => {
  it("retries network blips and SMTP 4xx until the cap", () => {
    assert.equal(mailFailureAction({code: "ETIMEDOUT"}, 1), "retry");
    assert.equal(mailFailureAction({responseCode: 421}, MAX_MAIL_ATTEMPTS - 1), "retry");
    assert.equal(mailFailureAction({code: "ECONNRESET"}, MAX_MAIL_ATTEMPTS), "fail");
  });

  it("gives up at once on permanent errors", () => {
    assert.equal(mailFailureAction({responseCode: 550}, 1), "fail"); // bad address
    assert.equal(mailFailureAction({code: "EAUTH", responseCode: 535}, 1), "fail"); // bad password
    assert.equal(mailFailureAction(new Error("weird"), 1), "fail");
  });
});
