/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { RestoreOutcome, RestoreRequest } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { Resources } from "../../src/resources.ts";
import { AccessFixture } from "../fixtures/access.fixture.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RemovedJournal } from "../fixtures/removed-journal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

describe("RestoreRunner's undo", { concurrency: true }, () => {
  it("returns, when asked, the plan that undoes the restore from the checkpoint taken before it, at only the paths it changed", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
    const now = await harness.snapshotAsync();
    const plan = await harness.planAsync(checkpoint);

    const result = await harness.service.restoreAsync(new RestoreRequest(harness.reference, plan, true));

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.deepEqual(await harness.snapshotAsync(), saved);
    const undo = RestoreFolder.presentOf(result.undo);
    assert.equal(undo.checkpoint, RestoreFolder.presentOf(result.before).id);
    assert.deepEqual(undo.paths, plan.steps.map(u => u.path));
    assert.deepEqual(undo.steps.map(u => u.path), plan.steps.map(u => u.path));
    assert.equal((await harness.restoreAsync(undo)).outcome, RestoreOutcome.Restored);
    assert.deepEqual(await harness.snapshotAsync(), now);
  });

  it("returns no undo, and writes none to the wire, when it isn't asked for or the restore didn't happen", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    await harness.writeAsync("a.txt", "a, changed again");

    const movedOn = await harness.service.restoreAsync(new RestoreRequest(harness.reference, plan, true));
    const restored = await harness.restoreAsync(await harness.planAsync(checkpoint));

    assert.equal(movedOn.outcome, RestoreOutcome.MovedOn);
    assert.equal(movedOn.undo, null);
    assert.equal(restored.outcome, RestoreOutcome.Restored);
    assert.equal(restored.undo, null);
    assert.equal(Object.hasOwn(restored.toJson(), "undo"), false);
  });

  it("keeps a finished restore Restored with no undo, and logs why, when the undo can't be planned", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    const cancel = new AbortController();
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
      if (record.type === JournalRecordType.Cleaning)
        cancel.abort();
    })));

    const result = await service.restoreAsync(new RestoreRequest(harness.reference, plan, true), cancel.signal);

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.equal(result.undo, null);
    assert.deepEqual(await harness.snapshotAsync(), saved);
    const logged = CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("The restore of the folder"));
    assert.equal(logged.length, 1);
    assert.ok(logged[0]?.startsWith(Resources.formatUndoNotPlanned(CheckpointsHarness.identity, "")) === true, String(logged[0]));
  });

  it("returns no undo, with nothing logged, when the folder is moved away just after its restore ended", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new RemovedJournal(file, () =>
      rename(harness.folder, path.join(harness.root, "moved")))));

    const result = await service.restoreAsync(new RestoreRequest(harness.reference, plan, true));

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.equal(result.undo, null);
    assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("The restore of the folder")), []);
  });

  it("returns no undo, with nothing logged, for a restore that finished but holds the folder up while it can't clean up", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    const plan = await harness.planAsync(checkpoint);
    let held = "";
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => new ScriptedJournal(file, async record => {
      if (record.type !== JournalRecordType.Cleaning)
        return;
      held = await RestoreFolder.of(harness).asideOfAsync("g");
      await writeFile(path.join(held, "x.txt"), "written after it was moved aside");
      await AccessFixture.denyRemovingAsync(held);
    })));

    try {
      const result = await service.restoreAsync(new RestoreRequest(harness.reference, plan, true));

      assert.equal(result.outcome, RestoreOutcome.Restored);
      assert.equal(result.undo, null);
      assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("The restore of the folder")), []);
    }
    finally {
      if (held !== "" && await RestoreFolder.existsAsync(held))
        await AccessFixture.allowRemovingAsync(held);
    }
  });
});
