/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, rename } from "node:fs/promises";
import { describe, it } from "node:test";

import { PreviewOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CreatedJournal } from "../fixtures/created-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

describe("RestoreRunner in a folder that is replaced while its journal is created", { concurrency: true }, () => {
  it("writes nothing into another folder that took its place while the journal was created, and says the folder changed", async t => {
    const folder = await SwappedFolder.prepareAsync(t);
    const { harness, plan, now, moved } = folder;
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new CreatedJournal(file, async () => await folder.swapAsync())));

    const result = await harness.restoreAsync(plan, service);

    assert.deepEqual([result.outcome, result.before], [RestoreOutcome.MovedOn, null]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved), folder.isJournalThere], [["other.txt"], now, true]);
    await folder.swapBackAsync();
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), folder.isJournalThere], [now, false]);
  });

  it("says the folder is missing when it was moved away then and nothing took its place", async t => {
    const folder = await SwappedFolder.prepareAsync(t);
    const { harness, plan, now, moved } = folder;
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new CreatedJournal(file, async () => await rename(harness.folder, moved))));

    assert.equal((await harness.restoreAsync(plan, service)).outcome, RestoreOutcome.FolderMissing);

    assert.deepEqual([existsSync(harness.folder), await harness.snapshotAsync(moved), folder.isJournalThere], [false, now, true]);
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), folder.isJournalThere], [now, false]);
  });

  it("captures, previews and restores the other folder meanwhile, and that restore ends the first one's journal", async t => {
    const folder = await SwappedFolder.prepareAsync(t);
    const { harness, plan, now } = folder;
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new CreatedJournal(file, async () => await folder.swapAsync())));
    assert.equal((await harness.restoreAsync(plan, service)).outcome, RestoreOutcome.MovedOn);
    const there = await harness.snapshotAsync();
    const checkpoint = await harness.checkpointAsync(null);
    await harness.writeAsync("other.txt", "changed");

    const preview = await harness.previewAsync(checkpoint);
    const isWaiting = folder.isJournalThere;
    const result = await harness.restoreAsync(await harness.planAsync(checkpoint));

    assert.deepEqual([preview.outcome, isWaiting, result.outcome, folder.isJournalThere], [PreviewOutcome.Planned, true, RestoreOutcome.Restored, false]);
    assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(folder.moved)], [there, now]);
  });
});
