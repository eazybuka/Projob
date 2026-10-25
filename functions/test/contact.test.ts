// Landing page contact form validation. Pure function, no emulator:
// run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {parseContactMessage} from "../src/contact.js";

const valid = {name: " Ada Obi ", email: "Ada@Example.com", subject: "Question", message: "Hello there"};

describe("parseContactMessage", () => {
  it("trims fields and lowercases the email", () => {
    assert.deepEqual(parseContactMessage(valid), {
      ok: true,
      value: {name: "Ada Obi", email: "ada@example.com", subject: "Question", message: "Hello there"},
    });
  });

  it("flags a filled honeypot as spam", () => {
    assert.deepEqual(parseContactMessage({...valid, website: "http://spam.example"}), {ok: false, spam: true});
  });

  it("rejects a missing or blank field", () => {
    assert.deepEqual(parseContactMessage({...valid, subject: "   "}), {ok: false, error: "Please fill in every field."});
    assert.deepEqual(parseContactMessage(undefined), {ok: false, error: "Please fill in every field."});
  });

  it("rejects a bad email", () => {
    assert.deepEqual(parseContactMessage({...valid, email: "not-an-email"}),
      {ok: false, error: "Please enter a valid email address."});
  });

  it("rejects an over-long field", () => {
    assert.deepEqual(parseContactMessage({...valid, message: "x".repeat(5001)}),
      {ok: false, error: "Your message is too long."});
  });

  it("ignores non-string values", () => {
    assert.deepEqual(parseContactMessage({...valid, name: ["Ada"]}), {ok: false, error: "Please fill in every field."});
  });
});
