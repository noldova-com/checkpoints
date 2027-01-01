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

import "@noldova/context.core";
import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

it("removes the other name of a file it put back only while both still are what it put there", async t => {
  const cases = [
    {
      name: "its path replaced, then its own content saved through the other name",
      isLinked: true, tries: 1, there: "saved meanwhile", kept: "an edit of the file itself",
      meanwhile: async (aside: string, target: string): Promise<void> => {
        await HeldRemoval.replaceAsync(target);
        await writeFile(aside, "an edit of the file itself");
      }
    },
    {
      name: "its path removed", isLinked: true, tries: 1, there: null, kept: "a, changed",
      meanwhile: async (_: string, target: string): Promise<void> => await rm(target)
    },
    {
      name: "saved while both names still are the same file", isLinked: true, tries: 2, there: "saved meanwhile", kept: null,
      meanwhile: async (_: string, target: string): Promise<void> => await HeldRemoval.saveAsync(target)
    },
    {
      name: "saved beside its copy, where the volume makes no hard link", isLinked: false, tries: 1, there: "a, changed", kept: "saved meanwhile",
      meanwhile: async (aside: string): Promise<void> => await HeldRemoval.saveAsync(aside)
    }
  ];
  for (const { name, isLinked, tries, there, kept, meanwhile } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      const checkpoint = await harness.checkpointAsync(null);
      await harness.writeAsync("a.txt", "a, changed");
      const plan = await harness.planAsync(checkpoint);
      const target = path.join(harness.folder, "a.txt");
      const held = HeldRemoval.start(u, v => v.endsWith(".old"), async v => await meanwhile(v, target));
      HeldRemoval.failOncePlaced(u);

      const service = await harness.createServiceAsync(isLinked ? ServiceSeams.system : ServiceSeams.system.withoutHardLinks());

      const result = await harness.restoreAsync(plan, service);

      assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, tries]);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), Object.isNull(kept) ? [] : [{ folder: "Files not put back", paths: ["a.txt"] }]);
      assert.equal(await RestoreFolder.existsAsync(target) ? await readFile(target, "utf8") : null, there);
      if (!Object.isNull(kept))
        assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), kept);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
