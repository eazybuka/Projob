// The in-memory reference-data cache: TTL, single-flight, stale-if-error.
// Pure, no emulator: run with `npm run test:unit`.
import {afterEach, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import {cached, clearCache, setCacheEnabled} from "../src/shared/cache.js";

describe("cached", () => {
  beforeEach(() => {
    clearCache();
    setCacheEnabled(true);
  });
  afterEach(() => setCacheEnabled(null));

  it("loads once and serves the copy until the TTL ends", async () => {
    let loads = 0;
    const load = async () => ++loads;
    assert.equal(await cached("k", 1000, load), 1);
    assert.equal(await cached("k", 1000, load), 1);
    assert.equal(loads, 1);
    // Past the TTL: loads again.
    assert.equal(await cached("k", 1000, load, Date.now() + 2000), 2);
  });

  it("shares one load between concurrent callers", async () => {
    let loads = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const load = async () => {
      loads++;
      await gate;
      return "v";
    };
    const all = Promise.all(Array.from({length: 50}, () => cached("k", 1000, load)));
    release();
    assert.deepEqual(new Set(await all), new Set(["v"]));
    assert.equal(loads, 1);
  });

  it("keeps serving the last good value when a reload fails", async () => {
    assert.equal(await cached("k", 1000, async () => "good"), "good");
    const later = Date.now() + 2000;
    assert.equal(await cached("k", 1000, async () => {
      throw new Error("firestore down");
    }, later), "good");
  });

  it("fails, and doesn't cache the failure, when there's nothing to fall back on", async () => {
    await assert.rejects(cached("k", 1000, async () => {
      throw new Error("boom");
    }), /boom/);
    assert.equal(await cached("k", 1000, async () => "ok"), "ok");
  });

  it("keeps keys apart and can be cleared", async () => {
    assert.equal(await cached("a", 1000, async () => 1), 1);
    assert.equal(await cached("b", 1000, async () => 2), 2);
    clearCache("a");
    assert.equal(await cached("a", 1000, async () => 3), 3);
    assert.equal(await cached("b", 1000, async () => 4), 2);
  });

  it("is a pass-through when disabled", async () => {
    setCacheEnabled(false);
    let loads = 0;
    await cached("k", 1000, async () => ++loads);
    await cached("k", 1000, async () => ++loads);
    assert.equal(loads, 2);
  });
});
