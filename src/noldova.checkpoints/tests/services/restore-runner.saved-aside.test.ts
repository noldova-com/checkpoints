/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("keeps a file it moved aside that another program saved while it held it", async t => {
  const harness = await CheckpointsHarness.startAsync(t);
  await harness.writeAsync("a.txt", "a");
  const checkpoint = await harness.checkpointAsync(null);
  await harness.writeAsync("a.txt", "a, changed");
  const plan = await harness.planAsync(checkpoint);
  const held = HeldRemoval.start(t, u => u.endsWith(".old"), HeldRemoval.saveAsync);

  const result = await harness.restoreAsync(plan);

  assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.Restored, 1]);
  assert.deepEqual(result.notPutBack.map(u => u.toJson()), [{ folder: "Files not put back", paths: ["a.txt"] }]);
  assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "a");
  assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), "saved meanwhile");
  await RestoreFolder.of(harness).assertCleanAsync();
});
