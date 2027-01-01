/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("takes no file for the one it moved aside when another program put it there, with the same content, while the one was held against reading", async t => {
  const cases = [
    { name: "as it cleans up", isAtCleanup: true, outcome: RestoreOutcome.Restored, there: "a", folders: [{ folder: "Files not put back", paths: ["a.txt"] }] },
    { name: "just after it moved aside", isAtCleanup: false, outcome: RestoreOutcome.RolledBack, there: "a, changed", folders: [] }
  ];
  for (const { name, isAtCleanup, outcome, there, folders } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      const checkpoint = await harness.checkpointAsync(null);
      await harness.writeAsync("a.txt", "a, changed");
      const plan = await harness.planAsync(checkpoint);
      const target = path.join(harness.folder, "a.txt");
      const held = HeldRemoval.startReading(u, v => v.endsWith(".old") && existsSync(target) === isAtCleanup,
        async v => await HeldRemoval.replaceAsync(v, "a, changed"));

      const result = await harness.restoreAsync(plan);

      assert.deepEqual([result.outcome, held.tries], [outcome, 1]);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), folders);
      assert.equal(await readFile(target, "utf8"), there);
      for (const { folder } of folders)
        assert.equal(await readFile(path.join(harness.folder, folder, "a.txt"), "utf8"), "a, changed");
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
