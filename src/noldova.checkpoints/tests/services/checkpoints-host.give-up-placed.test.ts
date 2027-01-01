/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { DeleteFolderOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";

it("doesn't name a file a given-up restore put in place itself and couldn't remove as one another program saved", async t => {
  const harness = await CheckpointsHarness.startAsync(t);
  await harness.writeAsync("a.txt", "a");
  const checkpoint = await harness.checkpointAsync(null);
  await rm(path.join(harness.folder, "a.txt"));
  await harness.writeAsync("b.txt", "b");
  const plan = await harness.planAsync(checkpoint);
  HeldRemoval.start(t, u => u === path.join(harness.folder, "a.txt"), async () => await Promise.resolve(), Number.POSITIVE_INFINITY);
  HeldRemoval.failOncePlaced(t);
  assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

  const deleted = await harness.deleteFolderAsync(true);

  assert.deepEqual([deleted.outcome, deleted.notPutBack], [DeleteFolderOutcome.Deleted, []]);
  assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "a");
});
