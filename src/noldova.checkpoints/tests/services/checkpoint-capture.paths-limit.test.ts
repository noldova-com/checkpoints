/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("A capture limited to paths in a folder too large to capture whole", () => {
  it("captures given paths that fit after a whole capture was refused as over 1 GiB, counting only what it reads, and previews them", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.fillPastCaptureLimitAsync();
    await harness.writeAsync("a.txt", "alpha");

    const refused = await harness.captureAsync(null);
    const taken = await harness.captureAsync("Before discard", null, ["a.txt"]);
    await harness.writeAsync("a.txt", "alpha 2");
    const preview = await harness.previewAsync(taken.checkpoint ?? assert.fail("The capture took no checkpoint."));

    assert.equal(refused.outcome, CaptureOutcome.TooLarge);
    assert.equal(taken.outcome, CaptureOutcome.Captured);
    assert.deepEqual([...(await harness.treeAsync(taken.checkpoint ?? assert.fail("The capture took no checkpoint."))).keys()].sort(),
      ["checkpoint.json", "files/a.txt"]);
    assert.deepEqual(preview.plan?.steps.map(u => u.path), ["a.txt"]);
  });
});
