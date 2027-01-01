/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("leaves a file saved meanwhile where nothing was before the restore, and names it in the restored folder itself", async t => {
  const cases = [
    { name: "saved in place", meanwhile: HeldRemoval.saveAsync, stayed: ["b/c.txt"], there: "saved meanwhile" },
    { name: "replaced", meanwhile: async (location: string): Promise<void> => await HeldRemoval.replaceAsync(location), stayed: ["b/c.txt"], there: "saved meanwhile" },
    { name: "unchanged", meanwhile: async (): Promise<void> => await Promise.resolve(), stayed: [], there: null }
  ];
  for (const { name, meanwhile, stayed, there } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      await harness.writeAsync("b/c.txt", "c");
      const checkpoint = await harness.checkpointAsync(null);
      await writeFile(path.join(harness.folder, "a.txt"), "a, changed");
      await rm(path.join(harness.folder, "b"), { recursive: true });
      const plan = await harness.planAsync(checkpoint);
      const target = path.join(harness.folder, "b", "c.txt");
      const held = HeldRemoval.start(u, v => v === target, meanwhile);
      HeldRemoval.failOncePlaced(u);

      const result = await harness.restoreAsync(plan);

      const expected = stayed.length === 0 ? [] : [{ folder: ".", paths: stayed }];
      assert.equal(result.outcome, RestoreOutcome.RolledBack);
      assert.ok(held.tries > 0);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), expected);
      assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack") ?? [],
        stayed.length === 0 ? [] : [{ identity: CheckpointsHarness.identity, notPutBack: expected }]);
      assert.equal(await RestoreFolder.existsAsync(target) ? await readFile(target, "utf8") : null, there);
      assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "a, changed");
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
