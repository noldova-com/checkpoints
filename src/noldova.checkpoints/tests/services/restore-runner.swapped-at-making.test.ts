/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("removes its own folder from another one that took the place just before it was made, and touches nothing where it may not have made it", async t => {
  await t.test("the other folder took the place before", async u => {
    const folder = await SwappedFolder.prepareAsync(u);
    const { harness, plan, now, moved } = folder;
    folder.age();
    const made = SwappedFolder.watchMaking(u, async () => await folder.swapAsync(), SwappedFolder.doNothingAsync);

    const result = await harness.restoreAsync(plan);

    assert.deepEqual([result.outcome, made()], [RestoreOutcome.MovedOn, 1]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved), folder.isJournalThere], [["other.txt"], now, false]);
  });

  await t.test("a copy with that folder in it took the place just after", async u => {
    const folder = await SwappedFolder.prepareAsync(u);
    const { harness, plan, now, moved } = folder;
    const copy = path.join(harness.root, "copy");
    SwappedFolder.watchMaking(u, SwappedFolder.doNothingAsync, async () => {
      await rename(harness.folder, moved);
      await cp(moved, harness.folder, { recursive: true });
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);
    await harness.listAsync();

    const copied = await harness.snapshotAsync();
    assert.ok(copied.some(([v]) => SwappedFolder.isOwnFolder(v)));
    assert.deepEqual([copied, folder.isJournalThere], [await harness.snapshotAsync(moved), true]);
    await rename(harness.folder, copy);
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(copy)], [now, copied]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  await t.test("the restored folder came back while the journal took that down", async u => {
    const folder = await SwappedFolder.prepareAsync(u);
    const { harness, plan, now, other } = folder;
    folder.age();
    SwappedFolder.watchMaking(u, async () => await folder.swapAsync(), SwappedFolder.doNothingAsync);
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
      if (record.type === JournalRecordType.Elsewhere)
        await folder.swapBackAsync();
    })));

    assert.equal((await harness.restoreAsync(plan, service)).outcome, RestoreOutcome.MovedOn);

    assert.deepEqual([await harness.snapshotAsync(), (await readdir(other)).length, folder.isJournalThere], [now, 2, true]);
    await folder.swapAsync();
    await harness.listAsync();
    assert.deepEqual([await readdir(harness.folder), folder.isJournalThere], [["other.txt"], false]);
  });
});
