/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CompareRequest, DiffTarget, ListRequest, PreviewOutcome, PreviewRequest, ReadOutcome, ReadRequest, RestoreOutcome, RestoreRequest
} from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { NamedFolder } from "../fixtures/named-folder.fixture.ts";
import { OtherIdentity } from "../fixtures/other-identity.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

describe("CheckpointsHost with two identities of one folder", { concurrency: true }, () => {
  for (const { name, nameAsync } of NamedFolder.all)
    it(`ends a restore of the other identity that stopped before it makes a checkpoint, by ${name}`, async t => {
      const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
      const folder = await nameAsync(harness);

      const captured = await OtherIdentity.captureAsync(harness.service, folder);

      assert.equal(captured.outcome, CaptureOutcome.Captured);
      assert.deepEqual(await OtherIdentity.missedAsync(harness.service, folder, captured), []);
      assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
      await RestoreFolder.of(harness).assertCleanAsync();
    });

  it("ends such a restore too when the folder's drive got another number since", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.afterFirst(JournalRecordType.Placing));
    await RestoreFolder.of(harness).renumberAsync();

    assert.equal((await OtherIdentity.captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.Captured);

    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("makes no checkpoint and no plan and restores nothing while a stopped restore of the other identity can't be ended, and lists its own", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const first = await OtherIdentity.captureAsync(harness.service, harness.folder);
    assert.ok(!Object.isNull(first.checkpoint));
    const reference = OtherIdentity.referenceOf(harness.folder);
    await harness.writeAsync("a.txt", "changed again");
    const { plan } = await harness.service.previewRestoreAsync(new PreviewRequest(reference, first.checkpoint.id, null));
    assert.ok(!Object.isNull(plan));
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));
    await rm(path.join(harness.store, "index"));
    const now = await harness.snapshotAsync();

    assert.equal((await OtherIdentity.captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.HeldUp);
    assert.equal((await harness.service.restoreAsync(new RestoreRequest(reference, plan))).outcome, RestoreOutcome.HeldUp);
    const preview = await harness.service.previewRestoreAsync(new PreviewRequest(reference, first.checkpoint.id, null));
    assert.deepEqual([preview.outcome, preview.plan], [PreviewOutcome.HeldUp, null]);

    assert.deepEqual(await harness.snapshotAsync(), now);
    assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(u => u.id), [first.checkpoint.id]);
    assert.ok(CheckpointsContext.messagesOf(harness.context.log).some(u => u.includes(`The stopped restore of the folder ${CheckpointsHarness.identity} can't be finished or undone`)));
  });

  it("compares a file with the folder's only once a restore of the other identity ended, one that stopped", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const request = await OtherIdentity.keepAsync(harness);
    await StoppedRestore.stopAsync(harness, await harness.planAsync(checkpoint), StopPoint.afterFirst(JournalRecordType.Placing));

    OtherIdentity.assertWholeDiff(await harness.service.readAsync(request));
  });

  it("compares two checkpoints, and reads and compares their files, without the folder, which a stopped restore of the other identity keeps as it is", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const { folder, checkpoint: first } = await OtherIdentity.keepAsync(harness);
    await harness.writeAsync("a.txt", "changed again");
    const second = RestoreFolder.presentOf((await OtherIdentity.captureAsync(harness.service, harness.folder)).checkpoint).id;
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

    assert.equal((await OtherIdentity.captureAsync(harness.service, elsewhere)).outcome, CaptureOutcome.Captured);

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

      assert.equal((await OtherIdentity.captureAsync(harness.service, harness.folder)).outcome, CaptureOutcome.HeldUp);
      assert.equal((await OtherIdentity.captureAsync(harness.service, elsewhere)).outcome, CaptureOutcome.Captured);

      assert.deepEqual([await harness.snapshotAsync(), await readFile(file, "utf8")], [now, text]);
    });
});
