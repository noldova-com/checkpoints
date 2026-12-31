/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, rename } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

it("changes nothing in a copy that took the folder's place between two tries of a removal, nor in the folder, and ends once that is back", async t => {
  const isAside = (location: string): boolean => location.endsWith(".old");
  const isStaged = (location: string): boolean => path.basename(path.dirname(location)).startsWith(".~") && !isAside(location);
  const isPlaced = (location: string): boolean => path.basename(location) === "a.txt";
  const cases = [
    { name: "a file moved aside, as the restore ends", isHeld: isAside, fails: "nowhere", outcome: RestoreOutcome.Restored },
    { name: "a prepared file", isHeld: isStaged, fails: "placing", outcome: RestoreOutcome.HeldUp },
    { name: "a file put in place", isHeld: isPlaced, fails: "placed", outcome: RestoreOutcome.HeldUp },
    { name: "the other name of a file put back", isHeld: isAside, fails: "placed", outcome: RestoreOutcome.HeldUp }
  ];
  for (const { name, isHeld, fails, outcome } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      const checkpoint = await harness.checkpointAsync(null);
      const restored = await harness.snapshotAsync();
      await harness.writeAsync("a.txt", "a, changed");
      const plan = await harness.planAsync(checkpoint);
      const before = await harness.snapshotAsync();
      const moved = path.join(harness.root, "moved");
      const copy = path.join(harness.root, "copy");
      let swapped: Awaited<ReturnType<CheckpointsHarness["snapshotAsync"]>> = [];
      const held = HeldRemoval.start(u, isHeld, async () => {
        await rename(harness.folder, moved);
        await cp(moved, harness.folder, { recursive: true, preserveTimestamps: true });
        swapped = await harness.snapshotAsync(moved);
      });
      if (fails === "placed")
        HeldRemoval.failOncePlaced(u);
      const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
        if (fails === "placing" && record.type === JournalRecordType.Placing)
          throw new FailureFixture("EIO: i/o error", "EIO");
      })));

      const result = await harness.restoreAsync(plan, service);

      assert.deepEqual([result.outcome, held.tries], [outcome, 1]);
      assert.ok(swapped.length > 1);
      assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(moved)], [swapped, swapped]);
      await rename(harness.folder, copy);
      await rename(moved, harness.folder);
      await harness.listAsync();
      assert.deepEqual(await harness.snapshotAsync(), outcome === RestoreOutcome.Restored ? restored : before);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
