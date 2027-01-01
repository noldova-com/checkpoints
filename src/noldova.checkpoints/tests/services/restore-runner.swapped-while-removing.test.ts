/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { readdir } from "node:fs/promises";
import { it, type TestContext } from "node:test";

import { FinishRestoreOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("goes on trying to remove its own folder from another one until the restored one is back, also after a stop", async t => {
  // Restores while another folder takes the place and a program holds the restore's own folder there. What is on the disk then is also what a stop
  // between making that folder and removing it leaves.
  const holdAsync = async (u: TestContext, isHeld: () => boolean): Promise<SwappedFolder> => {
    const folder = await SwappedFolder.prepareAsync(u);
    const { harness, plan } = folder;
    SwappedFolder.watchMaking(u, async () => await folder.swapAsync(), SwappedFolder.doNothingAsync);
    const { rmdir } = promises;
    u.mock.method(promises, "rmdir", async (...given: Parameters<typeof rmdir>): Promise<void> => {
      if (SwappedFolder.isOwnFolder(given[0]) && isHeld())
        throw new FailureFixture("EBUSY: resource busy or locked", "EBUSY");
      await rmdir(...given);
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

    const own = (await readdir(harness.folder)).filter(v => SwappedFolder.isOwnFolder(v));
    assert.deepEqual([own.length, folder.isJournalThere, await harness.snapshotAsync(folder.moved)], [1, true, folder.now]);
    assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), { identity: CheckpointsHarness.identity, paths: own });
    return folder;
  };

  await t.test("it is let go", async u => {
    let isHeld = true;
    const folder = await holdAsync(u, () => isHeld);
    const { harness, now } = folder;
    isHeld = false;
    const restarted = await harness.createServiceAsync(ServiceSeams.system);

    assert.equal((await harness.restoreAsync(folder.plan, restarted)).outcome, RestoreOutcome.MovedOn);

    assert.deepEqual([await readdir(harness.folder), folder.isJournalThere], [["other.txt"], true]);
    await folder.swapBackAsync();
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), await readdir(folder.other)], [now, ["other.txt"]]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  await t.test("it is held until the restored folder is back", async u => {
    const folder = await holdAsync(u, () => true);
    const { harness, now } = folder;
    await folder.swapBackAsync();
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), (await readdir(folder.other)).length], [now, 2]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  await t.test("it is let go and the person finishes the restore", async u => {
    let isHeld = true;
    const folder = await holdAsync(u, () => isHeld);
    isHeld = false;
    assert.equal((await folder.harness.finishRestoreAsync()).outcome, FinishRestoreOutcome.RolledBack);
    assert.deepEqual([await readdir(folder.harness.folder), folder.isJournalThere], [["other.txt"], false]);
  });
});
