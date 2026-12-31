/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CaptureRequest, type CaptureResult, type Checkpoint, type CheckpointsService, CompareRequest, DiffTarget, FolderReference, ListRequest, PreviewOutcome, PreviewRequest,
  ReadOutcome, ReadRequest, type ReadResult, RestoreOutcome, RestorePlan, RestoreRequest
} from "@noldova/checkpoints.protocol";

import type { JournalReading } from "../../src/models/journal-reading.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { FolderQueue } from "../../src/services/folder-queue.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { StoppedRestores } from "../../src/services/stopped-restores.ts";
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

  // Restores as the first identity, and asks something of the other once the files are moved aside, going on when that waits for the folder's turn,
  // or was answered without. Gives the folders it waited for.
  const askWhileHeldAsync = async <T>(t: TestContext, harness: CheckpointsHarness, checkpoint: Checkpoint,
    askAsync: (service: CheckpointsService) => Promise<T>): Promise<{ readonly answer: T; readonly service: CheckpointsService; readonly waited: readonly string[] }> => {
    const plan = await harness.planAsync(checkpoint);
    const { promise: waiting, resolve: wait } = Promise.withResolvers<void>();
    const { id } = RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder));
    const waited: string[] = [];
    const asked: Promise<T>[] = [];
    const watch = (method: "runAsync" | "shareAsync"): void => {
      const enterAsync = FolderQueue.prototype[method];
      t.mock.method(FolderQueue.prototype, method, async function (this: FolderQueue, ...given: Parameters<typeof enterAsync>): Promise<unknown> {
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

  for (const { name, nameAsync } of names) {
    it(`makes a whole checkpoint while a restore of the other identity is held, by ${name}`, async t => {
      const harness = await CheckpointsHarness.startAsync(t);
      const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
      const folder = await nameAsync(harness);

      const { answer, service, waited } = await askWhileHeldAsync(t, harness, checkpoint, u => captureAsync(u, folder));

      assert.deepEqual(waited, [RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder)).id]);
      assert.equal(answer.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await missedAsync(service, folder, answer), []);
      assert.deepEqual(await harness.snapshotAsync(), saved);
    });

    it(`ends a restore of the other identity that stopped before it makes a checkpoint, by ${name}`, async t => {
      const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
      const folder = await nameAsync(harness);

      const captured = await captureAsync(harness.service, folder);

      assert.equal(captured.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await missedAsync(harness.service, folder, captured), []);
      assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
  }

  it("ends such a restore too when the folder's drive got another number since", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
    await RestoreFolder.of(harness).renumberAsync();

    assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.Captured);

    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("makes no checkpoint and no plan and restores nothing while a stopped restore of the other identity can't be ended, and lists its own", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const first = await captureAsync(harness.service, harness.folder);
    assert.ok(!Object.isNull(first.checkpoint));
    const reference = new FolderReference(other, harness.folder);
    await harness.writeAsync("a.txt", "changed again");
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, first.checkpoint.id, null));
    assert.ok(!Object.isNull(plan));
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    await rm(path.join(harness.store, "index"));
    const now = await harness.snapshotAsync();

    assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.HeldUp);
    assert.equal((await harness.service.restoreAsync(new RestoreRequest(reference, plan))).outcome, RestoreOutcome.HeldUp);
    const preview = await harness.service.previewRestoreAsync(new PreviewRequest(reference, first.checkpoint.id, null));
    assert.deepEqual([preview.outcome, preview.plan], [PreviewOutcome.HeldUp, null]);

    assert.deepEqual(await harness.snapshotAsync(), now);
    assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(u => u.id), [first.checkpoint.id]);
    assert.ok(CheckpointsContext.messagesOf(harness.context.log).some(u => u.includes(`The stopped restore of the folder ${CheckpointsHarness.identity} can't be finished or undone`)));
  });

  it("makes a whole checkpoint of the folder a link leads to once its turn came, when it led to another one before", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const link = path.join(harness.root, "linked");
    const elsewhere = path.join(harness.root, "elsewhere");
    await mkdir(path.join(elsewhere, path.basename(harness.folder)), { recursive: true });
    const linkType = process.platform === "win32" ? "junction" : "dir";
    await symlink(elsewhere, link, linkType);
    const folder = path.join(link, path.basename(harness.folder));
    const before = RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(folder)).id;

    const { answer, service, waited } = await askWhileHeldAsync(t, harness, checkpoint, async u => {
      const { shareAsync } = FolderQueue.prototype;
      t.mock.method(FolderQueue.prototype, "shareAsync", async function (this: FolderQueue, identity: string, operation: () => Promise<unknown>, signal: AbortSignal): Promise<unknown> {
        return await shareAsync.call(this, identity, async () => {
          await unlink(link);
          await symlink(path.dirname(harness.folder), link, linkType);
          return await operation();
        }, signal);
      });
      return await captureAsync(u, folder);
    });

    assert.deepEqual(waited, [before, RestoreFolder.presentOf(await StoppedRestores.placeOfAsync(harness.folder)).id]);
    assert.equal(answer.outcome, CaptureOutcome.Captured);
    assert.deepEqual(await missedAsync(service, folder, answer), []);
  });

  // Has the other identity keep the folder as it is before the restore, and asks for a file of it beside what the folder has then.
  const keepAsync = async (harness: CheckpointsHarness): Promise<ReadRequest> => {
    const { checkpoint } = await captureAsync(harness.service, harness.folder);
    return new ReadRequest(new FolderReference(other, harness.folder), RestoreFolder.presentOf(checkpoint).id, "a.txt", new DiffTarget(null), 1024);
  };
  const assertWholeDiff = ({ outcome, content }: ReadResult): void => {
    assert.equal(outcome, ReadOutcome.Read);
    assert.deepEqual(Buffer.from(content).toString("utf8").split("\n").filter(u => /^[-+]/u.test(u)), ["-a, changed", "+a"]);
  };

  it("compares a file with the folder's only once a restore of the other identity ended, one that runs", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const request = await keepAsync(harness);

    assertWholeDiff((await askWhileHeldAsync(t, harness, checkpoint, u => u.readAsync(request))).answer);
  });

  it("compares a file with the folder's only once a restore of the other identity ended, one that stopped", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const request = await keepAsync(harness);
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));

    assertWholeDiff(await harness.service.readAsync(request));
  });

  it("compares two checkpoints, and reads and compares their files, without the folder, which a stopped restore of the other identity keeps as it is", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const { folder, checkpoint: first } = await keepAsync(harness);
    await harness.writeAsync("a.txt", "changed again");
    const second = RestoreFolder.presentOf((await captureAsync(harness.service, harness.folder)).checkpoint).id;
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    const now = await harness.snapshotAsync();

    assert.deepEqual((await harness.service.compareAsync(new CompareRequest(folder, first, second))).changes.map(u => u.path), ["a.txt"]);
    for (const against of [null, new DiffTarget(second)])
      assert.equal((await harness.service.readAsync(new ReadRequest(folder, first, "a.txt", against, 1024))).outcome, ReadOutcome.Read);

    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("leaves a restore alone that stopped in another folder", async t => {
    const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
    const now = await harness.snapshotAsync();
    const elsewhere = path.join(harness.root, "elsewhere");
    await mkdir(elsewhere);

    assert.equal((await captureAsync(harness.service, elsewhere)).outcome, CaptureOutcome.Captured);

    assert.deepEqual([await harness.snapshotAsync(), existsSync(path.join(harness.store, "restore.json"))], [now, true]);
  });

  for (const { name, damaged } of [{ name: "a later record", damaged: 1 }, { name: "the first record", damaged: 0 }])
    it(`makes no checkpoint of the folder while ${name} of the other identity's stopped restore can't be read, and one of another folder`, async t => {
      const { harness } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
      const file = path.join(harness.store, "restore.json");
      const lines = (await readFile(file, "utf8")).split("\n");
      const text = lines.map((u, v) => v === damaged ? "not a record" : u).join("\n");
      await writeFile(file, text);
      const now = await harness.snapshotAsync();
      assert.equal(await harness.fileTextAsync("a.txt"), null);
      const elsewhere = path.join(harness.root, "elsewhere");
      await mkdir(elsewhere);

      assert.equal((await captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.HeldUp);
      assert.equal((await captureAsync(harness.service, elsewhere)).outcome, CaptureOutcome.Captured);

      assert.deepEqual([await harness.snapshotAsync(), await readFile(file, "utf8")], [now, text]);
    });

  it("ends a stopped restore of the other identity also while that one looks at its journal for a restore in another folder", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
    const elsewhere = path.join(harness.root, "elsewhere");
    await mkdir(elsewhere);
    const { promise: looking, resolve: look } = Promise.withResolvers<void>();
    const { promise: peeked, resolve: peek } = Promise.withResolvers<void>();
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    const { readAsync, peekAsync } = RestoreJournal.prototype;
    let held: string | null = null;
    t.mock.method(RestoreJournal.prototype, "readAsync", async function (this: RestoreJournal): Promise<JournalReading | null> {
      held ??= this.file;
      look();
      if (this.file === held)
        await released;
      return await readAsync.call(this);
    });
    const plan = new RestorePlan(prepared.checkpoint.id, [], [], 0, 0, "0".repeat(64), null);
    const restoring = harness.service.restoreAsync(new RestoreRequest(new FolderReference(CheckpointsHarness.identity, elsewhere), plan));
    await looking;
    t.mock.method(RestoreJournal.prototype, "peekAsync", async function (this: RestoreJournal): Promise<JournalReading | null> {
      const reading = await peekAsync.call(this);
      peek();
      return reading;
    });

    const capturing = captureAsync(harness.service, harness.folder);
    await Promise.race([peeked, capturing]);
    release();

    assert.equal((await restoring).outcome, RestoreOutcome.HeldUp);
    const captured = await capturing;
    assert.equal(captured.outcome, CaptureOutcome.Captured);
    assert.deepEqual(await missedAsync(harness.service, harness.folder, captured), []);
    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
  });
});
