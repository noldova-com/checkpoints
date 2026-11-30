/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { truncateSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("A capture limited to paths in a folder too large to capture whole", { concurrency: true }, () => {
  const fillPastTheLimitAsync = async (harness: CheckpointsHarness): Promise<void> => {
    for (let count = 0; count < 103; count++)
      truncateSync(await harness.writeAsync(`part-${String(count).padStart(3, "0")}.bin`, ""), 10 * 1024 * 1024);
  };

  it("captures given paths that fit after a whole capture was refused as over 1 GiB, counting only what it reads", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await fillPastTheLimitAsync(harness);
    await harness.writeAsync("a.txt", "alpha");

    const refused = await harness.captureAsync(null);
    const taken = await harness.captureAsync("Before discard", null, ["a.txt"]);

    assert.equal(refused.outcome, CaptureOutcome.TooLarge);
    assert.equal(taken.outcome, CaptureOutcome.Captured);
    assert.deepEqual([...(await harness.treeAsync(taken.checkpoint ?? assert.fail("The capture took no checkpoint."))).keys()].sort(),
      ["checkpoint.json", "files/a.txt"]);
  });

  it("restores a checkpoint captured with paths in a folder too large to capture whole, since its own checkpoint first takes only those paths", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await fillPastTheLimitAsync(harness);
    await harness.writeAsync("a.txt", "alpha");
    const taken = await harness.captureAsync("Before discard", null, ["a.txt"]);
    const checkpoint = taken.checkpoint ?? assert.fail("The capture took no checkpoint.");
    await harness.writeAsync("a.txt", "alpha 2");

    const result = await harness.restoreAsync(await harness.planAsync(checkpoint));
    const before = result.before ?? assert.fail("The restore took no checkpoint first.");

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "alpha");
    assert.equal((await harness.contentAsync(before, "files/a.txt")).toString(), "alpha 2");
    assert.deepEqual(JSON.parse((await harness.contentAsync(before, "checkpoint.json")).toString())["paths"], ["a.txt"]);
  });
});
