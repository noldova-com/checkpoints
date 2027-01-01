/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, symlink, unlink } from "node:fs/promises";
import path from "node:path";
import { it, type TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, type Checkpoint, type CheckpointsService, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { FolderQueue } from "../../src/services/folder-queue.ts";
import { StoppedRestores } from "../../src/services/stopped-restores.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { NamedFolder } from "../fixtures/named-folder.fixture.ts";
import { OtherIdentity } from "../fixtures/other-identity.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

it("waits for the turn of a folder that a restore of the other identity has", async t => {
  // Restores as the first identity, and asks something of the other once the files are moved aside, going on when that waits for the folder's turn,
  // or was answered without. Gives the folders it waited for.
  const askWhileHeldAsync = async <T>(v: TestContext, harness: CheckpointsHarness, checkpoint: Checkpoint,
    askAsync: (service: CheckpointsService) => Promise<T>): Promise<{ readonly answer: T; readonly service: CheckpointsService; readonly waited: readonly string[] }> => {
    const plan = await harness.planAsync(checkpoint);
    const { promise: waiting, resolve: wait } = Promise.withResolvers<void>();
    const { id } = RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder));
    const waited: string[] = [];
    const asked: Promise<T>[] = [];
    const watch = (method: "runAsync" | "shareAsync"): void => {
      const enterAsync = FolderQueue.prototype[method];
      v.mock.method(FolderQueue.prototype, method, async function (this: FolderQueue, ...given: Parameters<typeof enterAsync>): Promise<unknown> {
        const entered = enterAsync.apply(this, given);
        if (given[0].includes(":"))
          waited.push(given[0]);
        if (given[0] === id)
          wait();
        return await entered;
      });
    };
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
      if (record.type !== JournalRecordType.Placing || asked.length > 0)
        return;
      assert.equal(await harness.fileTextAsync("a.txt"), null);
      watch("runAsync");
      watch("shareAsync");
      const asking = askAsync(service);
      asked.push(asking);
      await Promise.race([waiting, asking]);
    })));

    assert.equal((await harness.restoreAsync(plan, service)).outcome, RestoreOutcome.Restored);

    const [asking] = asked;
    assert.ok(!Object.isUndefined(asking));
    return { answer: await asking, service, waited };
  };

  for (const { name, nameAsync } of NamedFolder.all)
    await t.test(`makes a whole checkpoint while a restore of the other identity is held, by ${name}`, async v => {
      const harness = await CheckpointsHarness.startAsync(v);
      const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
      const folder = await nameAsync(harness);

      const { answer, service, waited } = await askWhileHeldAsync(v, harness, checkpoint, u => OtherIdentity.captureAsync(u, folder));

      assert.deepEqual(waited, [RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder)).id]);
      assert.equal(answer.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await OtherIdentity.missedAsync(service, folder, answer), []);
      assert.deepEqual(await harness.snapshotAsync(), saved);
    });

  await t.test("makes a whole checkpoint of the folder a link leads to once its turn came, when it led to another one before", async v => {
    const harness = await CheckpointsHarness.startAsync(v);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const link = path.join(harness.root, "linked");
    const elsewhere = path.join(harness.root, "elsewhere");
    await mkdir(path.join(elsewhere, path.basename(harness.folder)), { recursive: true });
    const linkType = process.platform === "win32" ? "junction" : "dir";
    await symlink(elsewhere, link, linkType);
    const folder = path.join(link, path.basename(harness.folder));
    const before = RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(folder)).id;

    const { answer, service, waited } = await askWhileHeldAsync(v, harness, checkpoint, async u => {
      const { shareAsync } = FolderQueue.prototype;
      v.mock.method(FolderQueue.prototype, "shareAsync", async function (this: FolderQueue, identity: string, operation: () => Promise<unknown>, signal: AbortSignal): Promise<unknown> {
        return await shareAsync.call(this, identity, async () => {
          await unlink(link);
          await symlink(path.dirname(harness.folder), link, linkType);
          return await operation();
        }, signal);
      });
      return await OtherIdentity.captureAsync(u, folder);
    });

    assert.deepEqual(waited, [before, RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder)).id]);
    assert.equal(answer.outcome, CaptureOutcome.Captured);
    assert.deepEqual(await OtherIdentity.missedAsync(service, folder, answer), []);
  });

  await t.test("compares a file with the folder's only once a restore of the other identity ended, one that runs", async v => {
    const harness = await CheckpointsHarness.startAsync(v);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const request = await OtherIdentity.keepAsync(harness);

    OtherIdentity.assertWholeDiff((await askWhileHeldAsync(v, harness, checkpoint, u => u.readAsync(request))).answer);
  });
});
