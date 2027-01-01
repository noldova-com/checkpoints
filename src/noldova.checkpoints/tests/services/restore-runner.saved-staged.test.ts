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

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { BlobStager } from "../../src/services/blob-stager.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

it("keeps a file it prepared that another program saved or replaced while it held it", async t => {
  const replaceAsync = async (location: string): Promise<void> => await HeldRemoval.replaceAsync(location, "a");
  const cases = [
    { name: "saved once every one was prepared", isWritten: true, isPlaced: false, isLinked: true, meanwhile: HeldRemoval.saveAsync, kept: "saved meanwhile" },
    { name: "saved when preparing them failed", isWritten: false, isPlaced: false, isLinked: true, meanwhile: HeldRemoval.saveAsync, kept: "saved meanwhile" },
    { name: "replaced by one with the same content", isWritten: true, isPlaced: false, isLinked: true, meanwhile: replaceAsync, kept: "a" },
    { name: "replaced so once the file was in place", isWritten: true, isPlaced: true, isLinked: true, meanwhile: replaceAsync, kept: "a" },
    { name: "replaced so once a copy was in place, without hard links", isWritten: true, isPlaced: true, isLinked: false, meanwhile: replaceAsync, kept: "a" }
  ];
  for (const { name, isWritten, isPlaced, isLinked, meanwhile, kept } of cases)
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      const checkpoint = await harness.checkpointAsync(null);
      await harness.writeAsync("a.txt", "a, changed");
      const plan = await harness.planAsync(checkpoint);
      const held = HeldRemoval.start(u, v => path.basename(path.dirname(v)).startsWith(".~") && !v.endsWith(".old"), meanwhile);
      const stageAsync = BlobStager.prototype.stageAsync;
      u.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...staged: Parameters<BlobStager["stageAsync"]>): Promise<void> {
        await stageAsync.apply(this, staged);
        if (!isWritten)
          throw new FailureFixture("EIO: i/o error", "EIO");
      });
      const seams = isLinked ? ServiceSeams.system : ServiceSeams.system.withoutHardLinks();
      const service = await harness.createServiceAsync(seams.withJournals(file => new ScriptedJournal(file, async record => {
        if (!isPlaced && record.type === JournalRecordType.Placing)
          throw new FailureFixture("EIO: i/o error", "EIO");
      })));

      const result = await harness.restoreAsync(plan, service);

      assert.deepEqual([result.outcome, held.tries], [RestoreOutcome.RolledBack, 1]);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), [{ folder: "Files not put back", paths: ["a.txt"] }]);
      assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "a, changed");
      assert.equal(await readFile(path.join(harness.folder, "Files not put back", "a.txt"), "utf8"), kept);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
