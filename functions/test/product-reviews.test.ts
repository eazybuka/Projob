// Product review input checks. Pure function, no emulator:
// run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {parseProductReview} from "../src/product-reviews.js";

const valid = {orderId: " po1 ", productId: "sProd", rating: 4, title: " Good ", comment: " Works well ", images: []};

describe("parseProductReview", () => {
  it("trims the text and keeps a whole-number rating", () => {
    assert.deepEqual(parseProductReview(valid), {
      orderId: "po1", productId: "sProd", rating: 4, title: "Good", comment: "Works well", images: [],
    });
  });

  it("rejects a missing order or product", () => {
    assert.throws(() => parseProductReview({...valid, orderId: ""}), /orderId and productId are required/);
    assert.throws(() => parseProductReview({...valid, productId: undefined}), /orderId and productId are required/);
  });

  it("rejects ratings outside 1-5 or with decimals", () => {
    for (const rating of [0, 6, 4.5, "5", null]) {
      if (rating === "5") {
        assert.equal(parseProductReview({...valid, rating}).rating, 5);
        continue;
      }
      assert.throws(() => parseProductReview({...valid, rating}), /whole number from 1 to 5/);
    }
  });

  it("accepts up to 6 https photo links only", () => {
    const photo = "https://firebasestorage.googleapis.com/x.jpg";
    assert.equal(parseProductReview({...valid, images: Array(6).fill(photo)}).images.length, 6);
    assert.throws(() => parseProductReview({...valid, images: Array(7).fill(photo)}), /Up to 6 photo links/);
    assert.throws(() => parseProductReview({...valid, images: ["javascript:alert(1)"]}), /Up to 6 photo links/);
  });

  it("caps long text", () => {
    const out = parseProductReview({...valid, title: "t".repeat(500), comment: "c".repeat(5000)});
    assert.equal(out.title.length, 120);
    assert.equal(out.comment.length, 2000);
  });
});
