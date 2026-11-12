// Expiry-date parsing for OCR'd identity documents. Pure functions, no emulator:
// run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {extractExpiryDate, findDates, mrzExpiry, normaliseOcrText, toIso} from "../src/shared/document-dates.js";

const NOW = new Date("2026-11-12T00:00:00Z");
const expiry = (text: string) => extractExpiryDate(text, NOW);

describe("findDates", () => {
  const isos = (text: string) => findDates(normaliseOcrText(text), NOW).map((d) => d.iso);

  it("reads month names, including French and two-digit years", () => {
    assert.deepEqual(isos("12 MAY 2030"), ["2030-05-12"]);
    assert.deepEqual(isos("12-May-30"), ["2030-05-12"]);
    assert.deepEqual(isos("12MAY2030"), ["2030-05-12"]);
    assert.deepEqual(isos("12 MAY /MAI 30"), ["2030-05-12"]);
    assert.deepEqual(isos("03 FEVR 2029"), ["2029-02-03"]);
    assert.deepEqual(isos("September 4, 2031"), ["2031-09-04"]);
  });

  it("reads numeric dates day first, year first, and month first when it must", () => {
    assert.deepEqual(isos("12/05/2030"), ["2030-05-12"]);
    assert.deepEqual(isos("12.05.30"), ["2030-05-12"]);
    assert.deepEqual(isos("2030-05-12"), ["2030-05-12"]);
    assert.deepEqual(isos("05/25/2030"), ["2030-05-25"]);
  });

  it("puts old two-digit years in the last century", () => {
    assert.deepEqual(isos("01 JAN 85"), ["1985-01-01"]);
  });

  it("skips impossible dates and long ID numbers", () => {
    assert.deepEqual(isos("31/02/2030"), []);
    assert.deepEqual(isos("NIN 12345678901"), []);
  });

  it("fixes OCR reading 0 as O inside numbers", () => {
    assert.deepEqual(isos("12/O5/2O30"), ["2030-05-12"]);
  });
});

describe("toIso", () => {
  it("rejects out-of-range parts", () => {
    assert.equal(toIso(2030, 13, 1), null);
    assert.equal(toIso(2030, 2, 29), null);
    assert.equal(toIso(2028, 2, 29), "2028-02-29");
  });
});

describe("mrzExpiry", () => {
  it("reads expiry from passport line 2", () => {
    const mrz = "P<NGAOBI<<ADA<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nA123456784NGA9001015F3005125<<<<<<<<<<<<<<06";
    assert.equal(mrzExpiry(normaliseOcrText(mrz)), "2030-05-12");
  });
});

describe("extractExpiryDate", () => {
  it("prefers the date beside an expiry label over a later unlabelled one", () => {
    const text = "DATE OF BIRTH 01/01/1990\nDATE OF ISSUE 12/05/2025\nEXPIRY DATE 11/05/2030\nPRINTED 01/01/2031";
    assert.deepEqual(expiry(text).expiryDate, "2030-05-11");
    assert.equal(expiry(text).source, "label");
  });

  it("reads a label on the line above the date", () => {
    const text = "Date of Expiry / Date d'expiration\n12 MAY /MAI 30";
    assert.equal(expiry(text).expiryDate, "2030-05-12");
  });

  it("falls back to the latest date that isn't birth or issue", () => {
    const text = "FEDERAL REPUBLIC OF NIGERIA\nDOB 04-03-1992\n15-08-2024\n15-08-2029";
    assert.equal(expiry(text).expiryDate, "2029-08-15");
    assert.equal(expiry(text).source, "latest");
  });

  it("ignores dates labelled birth or issue when nothing else is there", () => {
    const text = "DATE OF BIRTH 04 MAR 1992\nISSUE DATE 15 AUG 2024";
    assert.deepEqual(expiry(text), {expiryDate: null, source: null, dates: ["1992-03-04", "2024-08-15"]});
  });

  it("uses the passport MRZ first", () => {
    const text = "EXP 01 JAN 2029\nA123456784NGA9001015F3005125<<<<<<<<<<<<<<06";
    assert.equal(expiry(text).expiryDate, "2030-05-12");
    assert.equal(expiry(text).source, "mrz");
  });

  it("returns nothing for text with no dates", () => {
    assert.deepEqual(expiry("NATIONAL IDENTITY NUMBER SLIP"), {expiryDate: null, source: null, dates: []});
    assert.deepEqual(expiry(""), {expiryDate: null, source: null, dates: []});
  });
});
