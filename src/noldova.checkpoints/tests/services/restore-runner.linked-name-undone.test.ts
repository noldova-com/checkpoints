/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("names a file saved where nothing was before the restore also when it is a hard link to one saved at another path", async t => {
  const harness = await CheckpointsHarness.startAsync(t);
  await harness.writeAsync("a.txt", "a");
  await harness.writeAsync("b.txt", "b");
  const checkpoint = await harness.checkpointAsync(null);
  await harness.writeAsync("a.txt", "a, changed");
  await rm(path.join(harness.folder, "b.txt"));
  const plan = await harness.planAsync(checkpoint);
  const [saved, linked] = [path.join(harness.folder, "a.txt"), path.join(harness.folder, "b.txt")];
  HeldRemoval.failOncePlaced(t, async () => {
    await HeldRemoval.replaceAsync(saved);
    await rm(linked);
    await link(saved, linked);
  });

  const result = await harness.restoreAsync(plan);

  assert.equal(result.outcome, RestoreOutcome.RolledBack);
  assert.deepEqual(result.notPutBack.map(u => u.toJson()), [{ folder: "Files not put back", paths: ["a.txt"] }, { folder: ".", paths: ["b.txt"] }]);
  assert.deepEqual(await Promise.all([saved, linked].map(async u => await readFile(u, "utf8"))), ["saved meanwhile", "saved meanwhile"]);
  await RestoreFolder.of(harness).assertCleanAsync();
});
