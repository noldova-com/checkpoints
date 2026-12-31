/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CaptureRequest, type CaptureResult, type CheckpointsService, FolderReference, ListRequest, PreviewRequest, RestoreOutcome, RestoreRequest
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { FolderQueue } from "../../src/services/folder-queue.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost with two identities of one folder", () => {
  const other = "project-2";
  const captureAsync = async (service: CheckpointsService, folder: string): Promise<CaptureResult> =>
    await service.captureAsync(new CaptureRequest(new FolderReference(other, folder), null));
  // The paths a checkpoint of the other identity doesn't hold as they are in the folder.
  const missedAsync = async (service: CheckpointsService, folder: string, { checkpoint }: CaptureResult): Promise<readonly string[]> => {
    assert.ok(!Object.isNull(checkpoint));
    const { plan } = await service.previewRestoreAsync(new PreviewRequest(new FolderReference(other, folder), checkpoint.id, null));
    assert.ok(!Object.isNull(plan));
    return plan.steps.map(t => t.path);
  };
  const names = [
    { name: "the same path", nameAsync: async (harness: CheckpointsHarness): Promise<string> => await Promise.resolve(harness.folder) },
    { name: "a path in another letter case", nameAsync: async ({ folder }: CheckpointsHarness): Promise<string> => {
      const cased = path.join(path.dirname(folder), path.basename(folder).toUpperCase());
      return await Promise.resolve(existsSync(cased) ? cased : folder);
    } },
    { name: "a path through a link", nameAsync: async (harness: CheckpointsHarness): Promise<string> => {
      const link = path.join(harness.root, "linked");
      await symlink(path.dirname(harness.folder), link, process.platform === "win32" ? "junction" : "dir");
      return path.join(link, path.basename(harness.folder));
    } }
  ];

  for (const { name, nameAsync } of names) {
    it(`makes a whole checkpoint while a restore of the other identity is held, by ${name}`, async t => {
      const harness = await CheckpointsHarness.startAsync(t);
      const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
      const plan = await harness.planAsync(checkpoint);
      const folder = await nameAsync(harness);
      const { promise: waiting, resolve: wait } = Promise.withResolvers<void>();
      const shareAsync = FolderQueue.prototype.shareAsync;
      const capturing: Promise<CaptureResult>[] = [];
      const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
        if (record.type !== JournalRecordType.Aside || capturing.length > 0)
          return;
        t.mock.method(FolderQueue.prototype, "shareAsync", async function (this: FolderQueue, ...given: Parameters<typeof shareAsync>): Promise<unknown> {
          const shared = shareAsync.apply(this, given);
          wait();
          return await shared;
        });
        const capture = captureAsync(service, folder);
        capturing.push(capture);
        await Promise.race([waiting, capture]);
      })));

      const restored = await harness.restoreAsync(plan, service);
      const [captured] = await Promise.all(capturing);

      assert.equal(restored.outcome, RestoreOutcome.Restored);
      assert.ok(!Object.isUndefined(captured));
      assert.equal(captured.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await missedAsync(service, folder, captured), []);
      assert.deepEqual(await harness.snapshotAsync(), saved);
    });

    it(`ends a restore of the other identity that stopped before it makes a checkpoint, by ${name}`, async t => {
      const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Aside));
      const folder = await nameAsync(harness);

      const captured = await captureAsync(harness.service, folder);

      assert.equal(captured.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await missedAsync(harness.service, folder, captured), []);
      assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
  }

  it("ends such a restore too when the folder's drive got another number since", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Aside));
    await RestoreFolder.of(harness).renumberAsync();

    assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.Captured);

    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("makes no checkpoint and restores nothing while a stopped restore of the other identity can't be ended, and lists its own", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const first = await captureAsync(harness.service, harness.folder);
    assert.ok(!Object.isNull(first.checkpoint));
    const reference = new FolderReference(other, harness.folder);
    await harness.writeAsync("a.txt", "changed again");
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, first.checkpoint.id, null));
    assert.ok(!Object.isNull(plan));
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Aside));
    await rm(path.join(harness.store, "index"));
    const now = await harness.snapshotAsync();

    assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.HeldUp);
    assert.equal((await harness.service.restoreAsync(new RestoreRequest(reference, plan))).outcome, RestoreOutcome.HeldUp);

    assert.deepEqual(await harness.snapshotAsync(), now);
    assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(u => u.id), [first.checkpoint.id]);
    assert.ok(CheckpointsContext.messagesOf(harness.context.log).some(u => u.includes(`The stopped restore of the folder ${CheckpointsHarness.identity} can't be finished or undone`)));
  });

  it("leaves a restore alone that stopped in another folder, or whose journal can't be read", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Aside));
    const now = await harness.snapshotAsync();
    const elsewhere = path.join(harness.root, "elsewhere");
    await mkdir(elsewhere);

    assert.equal((await captureAsync(harness.service, elsewhere)).outcome, CaptureOutcome.Captured);
    assert.deepEqual([await harness.snapshotAsync(), existsSync(path.join(harness.store, "restore.json"))], [now, true]);

    await writeFile(path.join(harness.store, "restore.json"), "not a journal\n");
    assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.Captured);
    assert.deepEqual([await harness.snapshotAsync(), existsSync(path.join(harness.store, "restore.json"))], [now, true]);
  });
});
