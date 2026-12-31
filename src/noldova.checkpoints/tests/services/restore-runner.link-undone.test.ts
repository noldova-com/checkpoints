/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, readFile, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("names no file of another folder that a link leads to, when the link is back in the place of a folder", async t => {
  const harness = await CheckpointsHarness.startAsync(t);
  await harness.writeAsync("b/c.txt", "c");
  const checkpoint = await harness.checkpointAsync(null);
  const outside = path.join(path.dirname(harness.folder), "outside");
  await rm(path.join(harness.folder, "b"), { recursive: true });
  await mkdir(outside);
  await HeldRemoval.saveAsync(path.join(outside, "c.txt"));
  await symlink(outside, path.join(harness.folder, "b"), "junction");
  const plan = await harness.planAsync(checkpoint);
  HeldRemoval.failOncePlaced(t);

  const result = await harness.restoreAsync(plan);

  assert.deepEqual([result.outcome, result.notPutBack], [RestoreOutcome.RolledBack, []]);
  assert.equal(await readFile(path.join(harness.folder, "b", "c.txt"), "utf8"), "saved meanwhile");
  await RestoreFolder.of(harness).assertCleanAsync();
});
