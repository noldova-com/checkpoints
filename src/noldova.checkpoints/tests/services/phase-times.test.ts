/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Resources } from "../../src/resources.ts";
import { PhaseTimes } from "../../src/services/phase-times.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

describe("PhaseTimes", () => {
  it("gives each phase the time since the one before, in whole milliseconds, then the counts", () => {
    const clock = new ManualClock();
    const times = new PhaseTimes(clock);

    clock.tick(2.4);
    times.end("walk");
    clock.tick(0.6);
    times.end("read");
    times.end("commit");
    times.count("files read", 3);
    times.count("bytes read", 0);

    assert.equal(times.format(), "walk 2 ms, read 1 ms, commit 0 ms; files read 3, bytes read 0");
  });

  it("gives the phases alone without counts, and nothing before a phase ends", () => {
    const clock = new ManualClock();
    const times = new PhaseTimes(clock);
    const before = times.format();

    clock.tick(9);
    times.end("stop");

    assert.deepEqual([before, times.format()], ["", "stop 9 ms"]);
  });

  it("writes a line with no times as its outcome alone", () => {
    assert.deepEqual([Resources.formatCaptureTimes("a", "failed", ""), Resources.formatHousekeepingTimes("a", "failed", "walk 1 ms")],
      ["Capture of the folder a: failed.", "Packing the store of the folder a: failed; walk 1 ms."]);
  });
});
