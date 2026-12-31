/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";

it("names no file that is back under its own name when the system also finds it under the checkpoint's, in other letter case", async t => {
  const harness = await CheckpointsHarness.startAsync(t);
  await harness.writeAsync("Menu.txt", "a");
  const checkpoint = await harness.checkpointAsync(null);
  await rename(path.join(harness.folder, "Menu.txt"), path.join(harness.folder, "menu.txt"));
  await harness.writeAsync("menu.txt", "a, changed");
  const plan = await harness.planAsync(checkpoint);
  const before = await harness.snapshotAsync();
  HeldRemoval.failOncePlaced(t);

  const result = await harness.restoreAsync(plan);

  assert.deepEqual([result.outcome, result.notPutBack], [RestoreOutcome.RolledBack, []]);
  assert.deepEqual(await harness.snapshotAsync(), before);
});
