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

it("removes a file it put in place at a later try only while nobody saved it", async t => {
  const cases = [
    { name: "saved in place", meanwhile: HeldRemoval.saveAsync, isSaved: true },
    { name: "replaced", meanwhile: async (location: string): Promise<void> => await HeldRemoval.replaceAsync(location), isSaved: true },
    { name: "unchanged", meanwhile: async (): Promise<void> => await Promise.resolve(), isSaved: false }
  ];
  for (const { name, meanwhile, isSaved } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      const checkpoint = await harness.checkpointAsync(null);
      await harness.writeAsync("a.txt", "a, changed");
      const plan = await harness.planAsync(checkpoint);
      const now = await harness.snapshotAsync();
      const held = HeldRemoval.start(u, v => v === path.join(harness.folder, "a.txt"), meanwhile);
      HeldRemoval.failOncePlaced(u);

      const result = await harness.restoreAsync(plan);

      assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, isSaved ? 1 : 2]);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), isSaved ? [{ folder: "Files not put back", paths: ["a.txt"] }] : []);
      assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), isSaved ? "saved meanwhile" : "a, changed");
      if (isSaved)
        assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), "a, changed");
      else
        assert.deepEqual(await harness.snapshotAsync(), now);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
