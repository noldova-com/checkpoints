/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { appendFile, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, FilesNotPutBack, FinishRestoreOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";
import { ProcessPresence } from "@noldova/desktop.runtime";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { StopPoint } from "../fixtures/stop-point.fixture.ts";
import { StoppedRestore } from "../fixtures/stopped-restore.fixture.ts";
import { StoppedRun } from "../fixtures/stopped-run.fixture.ts";

const RECORDS: readonly JournalRecordType[] = [
  JournalRecordType.Applying, JournalRecordType.Aside, JournalRecordType.Aside, JournalRecordType.Aside,
  JournalRecordType.Aside, JournalRecordType.Aside, JournalRecordType.Aside, JournalRecordType.Aside,
  JournalRecordType.Aside, JournalRecordType.Created, JournalRecordType.Created, JournalRecordType.Placing,
  JournalRecordType.Placing, JournalRecordType.Placing, JournalRecordType.Placing, JournalRecordType.Placing,
  JournalRecordType.Placing, JournalRecordType.Removing, JournalRecordType.Cleaning
];

describe("RestoreRunner, interrupted", { concurrency: true }, () => {
  it("restores in full the run its stopped restores are cut from, writing exactly the records they stop at to its journal", async t => {
    const reference = await CheckpointsHarness.startAsync(t);
    let full: ScriptedJournal | undefined;
    const service = await reference.createServiceAsync(ServiceSeams.system.withJournals(file => full = new ScriptedJournal(file)));
    const prepared = await PreparedRestore.prepareAsync(reference);

    const result = await reference.restoreAsync(await reference.planAsync(prepared.checkpoint), service);

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.deepEqual(await reference.snapshotAsync(), prepared.saved);
    assert.deepEqual(full?.appended.map(u => u.type), RECORDS);
  });

  RECORDS.forEach((type, record) => {
    it(`finishes a restore interrupted before record ${record} (${type.value}) of its journal once applying, or discards it before, when the folder is next opened`, async t => {
      const { harness, prepared, now } = await StoppedRun.stopAsync(t, StopPoint.before(record));
      const applying = (await RestoreFolder.of(harness).recordsAsync()).some(u => u.type === JournalRecordType.Applying);
      await harness.listAsync();

      assert.deepEqual(await harness.snapshotAsync(), applying ? prepared.saved : now);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
  });

  it("undoes a stopped restore around files changed since: they stay, and what the restore had moved aside for them goes into a new folder", async t => {
    const { harness, now } = await StoppedRun.stopAsync(t, StopPoint.before(RECORDS.lastIndexOf(JournalRecordType.Placing)));
    assert.equal(await harness.fileTextAsync("a.txt"), "a");
    await appendFile(path.join(harness.folder, "a.txt"), ", changed since");
    await harness.writeAsync("é/ü.txt", "another program's");
    await harness.writeAsync("Files not put back/a.txt", "of an earlier restore");

    assert.equal((await harness.captureAsync(null)).outcome, CaptureOutcome.Captured);

    const expected = new Map<string, string | null>(now);
    const encode = (text: string): string => Buffer.from(text).toString("base64");
    expected.set("a.txt", encode("a, changed since")).set("é/ü.txt", encode("another program's"));
    expected.set("Files not put back", null).set("Files not put back/a.txt", encode("of an earlier restore"));
    expected.set("Files not put back 2", null).set("Files not put back 2/a.txt", encode("a, changed"));
    expected.set("Files not put back 2/é", null).set("Files not put back 2/é/ü.txt", encode("ü, changed"));
    assert.deepEqual(new Map(await harness.snapshotAsync()), expected);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("finishes a restore interrupted at the removal of its journal when the folder is next opened", async t => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.atRemoval());
    assert.ok((await RestoreFolder.of(harness).recordsAsync()).some(u => u.type === JournalRecordType.Applying));
    await harness.listAsync();

    assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  RECORDS.forEach((type, record) => {
    if (record === 0)
      return;
    it(`finishes a restore interrupted after record ${record} (${type.value}) of its journal and before what it names when the folder is next opened`, async t => {
      const { harness, prepared } = await StoppedRun.stopAsync(t, StopPoint.after(record));
      await harness.listAsync();

      assert.deepEqual(await harness.snapshotAsync(), prepared.saved);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
  });

  const stopAroundMadeAsync = async (t: TestContext, stopAt: (made: number) => StopPoint): Promise<void> => {
    const run = await CheckpointsHarness.startAsync(t);
    const first = await PreparedRestore.prepareAsync(run);
    let journal: ScriptedJournal | undefined;
    await run.restoreAsync(await run.planAsync(first.checkpoint), await run.createServiceAsync(ServiceSeams.system.withJournals(file => journal = new ScriptedJournal(file, RestoreFolder.of(run).actionOf("loseAsides")))));
    const made = journal?.appended.findIndex(u => u.type === JournalRecordType.Made) ?? -1;
    assert.ok(made > 0);

    const { harness, now } = await StoppedRun.stopAsync(t, stopAt(made), "loseAsides");
    await harness.listAsync();

    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  it("finishes a rollback stopped just before it records a folder it makes again when the folder is next opened", async t => {
    await stopAroundMadeAsync(t, made => StopPoint.before(made));
  });

  it("finishes a rollback stopped just after it records a folder it makes again when the folder is next opened", async t => {
    await stopAroundMadeAsync(t, made => StopPoint.after(made));
  });

  const stopRollbackAsync = async (t: TestContext, stop: StopPoint): Promise<void> => {
    const { harness, now } = await StoppedRun.stopAsync(t, stop, "loseStageOnPlacing");
    await harness.listAsync();

    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  it("finishes a rollback interrupted just after it was recorded when the folder is next opened", async t => {
    await stopRollbackAsync(t, StopPoint.afterFirst(JournalRecordType.RollingBack));
  });

  it("finishes a rollback interrupted at the journal's removal when the folder is next opened", async t => {
    await stopRollbackAsync(t, StopPoint.atRemoval());
  });

  // While a restore that had begun waits for its folder, captures are refused. One that hadn't begun has nothing to put right, so they go on.
  const waitForFolderAsync = async (t: TestContext, stop: StopPoint, action: string, finishes: boolean, begun: boolean = true): Promise<void> => {
    const { harness, prepared, now } = await StoppedRun.stopAsync(t, stop, action);
    const journal = path.join(harness.store, "restore.json");
    const stopped = await readFile(journal, "utf8");
    const moved = `${harness.folder}-moved`;
    await rename(harness.folder, moved);

    await harness.listAsync();
    assert.equal((await harness.captureAsync(null)).outcome, begun ? CaptureOutcome.HeldUp : CaptureOutcome.FolderMissing);
    assert.deepEqual([await RestoreFolder.existsAsync(harness.folder), await readFile(journal, "utf8")], [false, stopped]);
    assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), begun ? { identity: CheckpointsHarness.identity, paths: [] } : undefined);

    await mkdir(harness.folder);
    await writeFile(path.join(harness.folder, "a.txt"), "another folder's");
    await harness.listAsync();
    assert.equal((await harness.captureAsync(null)).outcome, begun ? CaptureOutcome.HeldUp : CaptureOutcome.Captured);
    assert.deepEqual([await readdir(harness.folder), await harness.fileTextAsync("a.txt"), await readFile(journal, "utf8")], [["a.txt"], "another folder's", stopped]);

    await rm(harness.folder, { recursive: true });
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual(await harness.snapshotAsync(), finishes ? prepared.saved : now);
    await RestoreFolder.of(harness).assertCleanAsync();
  };

  it("changes nothing while the folder of a restore that stopped before it began is gone or another, and removes what it staged once the folder is back", async t => {
    await waitForFolderAsync(t, StopPoint.before(0), "none", false, false);
  });

  it("changes nothing while the folder of a restore that stopped as it began is gone or another, and finishes it once the folder is back", async t => {
    await waitForFolderAsync(t, StopPoint.after(0), "none", true);
  });

  it("changes nothing while the folder of a restore that stopped as it placed files is gone or another, and finishes it once the folder is back", async t => {
    await waitForFolderAsync(t, StopPoint.before(RECORDS.lastIndexOf(JournalRecordType.Placing)), "none", true);
  });

  it("changes nothing while the folder of a restore that stopped as it cleaned up is gone or another, and finishes it once the folder is back", async t => {
    await waitForFolderAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "none", true);
  });

  it("changes nothing while the folder of a restore that stopped as it rolled back is gone or another, and undoes it once the folder is back", async t => {
    await waitForFolderAsync(t, StopPoint.afterFirst(JournalRecordType.RollingBack), "loseStageOnPlacing", false);
  });

  const goOnAsync = async (t: TestContext, stop: StopPoint, action: string, finishes: boolean): Promise<void> => {
    const { harness, prepared, now } = await StoppedRun.stopAsync(t, stop, action);
    await RestoreFolder.of(harness).renumberAsync();
    await harness.listAsync();

    assert.deepEqual(await harness.snapshotAsync(), finishes ? prepared.saved : now);
    await RestoreFolder.of(harness).assertCleanAsync();
    assert.equal(harness.context.events.get("checkpoints.restoreHeldUp")?.length, 0);
  };

  it("removes what a restore staged that stopped before it began, when the folder's drive got another number since", async t => {
    await goOnAsync(t, StopPoint.before(0), "none", false);
  });

  it("finishes a restore that stopped as it began, moved files aside, placed them or cleaned up, when the folder's drive got another number since", async t => {
    await goOnAsync(t, StopPoint.after(0), "none", true);
    await goOnAsync(t, StopPoint.before(RECORDS.lastIndexOf(JournalRecordType.Aside)), "none", true);
    await goOnAsync(t, StopPoint.before(RECORDS.lastIndexOf(JournalRecordType.Placing)), "none", true);
    await goOnAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning), "none", true);
  });

  it("undoes a restore that stopped as it rolled back, when the folder's drive got another number since", async t => {
    await goOnAsync(t, StopPoint.afterFirst(JournalRecordType.RollingBack), "loseStageOnPlacing", false);
  });

  const waitWithoutMarkAsync = async (t: TestContext, stop: StopPoint, changeAsync: (mark: string, journal: RestoreJournal) => Promise<void>,
    captured: CaptureOutcome = CaptureOutcome.HeldUp): Promise<void> => {
    const { harness } = await StoppedRun.stopAsync(t, stop);
    await RestoreFolder.of(harness).renumberAsync();
    await changeAsync(RestoreFolder.of(harness).locationOf(`${await RestoreFolder.of(harness).stagingAsync()}/mark`), new RestoreJournal(path.join(harness.store, "restore.json")));
    const stopped = await harness.snapshotAsync();
    const journal = await readFile(path.join(harness.store, "restore.json"), "utf8");

    await harness.listAsync();
    assert.equal((await harness.captureAsync(null)).outcome, captured);

    assert.deepEqual([await harness.snapshotAsync(), await readFile(path.join(harness.store, "restore.json"), "utf8")], [stopped, journal]);
  };

  it("changes nothing in a folder on a drive with another number when the restore's mark is gone, is a copy, or was never written", async t => {
    const placing = StopPoint.before(RECORDS.lastIndexOf(JournalRecordType.Placing));
    await waitWithoutMarkAsync(t, placing, async mark => await rm(mark));
    await waitWithoutMarkAsync(t, placing, async mark => {
      const text = await readFile(mark);
      await rm(mark);
      await writeFile(mark, text);
    });
    await waitWithoutMarkAsync(t, placing, async (mark, earlier) => {
      await rm(mark);
      const { records } = RestoreFolder.presentOf(await earlier.readAsync());
      await earlier.replaceAsync(records.map(u => u.type === JournalRecordType.Applying ? JournalRecord.Applying : u));
    });
  });

  it("changes nothing in another folder of the same number on a drive with another one, when the restore stopped before it began", async t => {
    await waitWithoutMarkAsync(t, StopPoint.before(0), async mark => await rm(path.dirname(mark), { recursive: true }), CaptureOutcome.Captured);
  });

  const tellAsync = async (t: TestContext, stop: StopPoint): Promise<void> => {
    const { harness, prepared } = await StoppedRun.stopAsync(t, stop, "writeAsideOnCleaning");
    await harness.listAsync();

    const kept = Buffer.from("written after it was moved aside").toString("base64");
    const expected = new Map<string, string | null>([...prepared.saved, ["Files not put back", null], ["Files not put back/a.txt", kept]]);
    assert.deepEqual(new Map(await harness.snapshotAsync()), expected);
    assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack"),
      [{ identity: CheckpointsHarness.identity, notPutBack: [{ folder: "Files not put back", paths: ["a.txt"] }] }]);
    await RestoreFolder.of(harness).assertCleanAsync();
    await harness.listAsync();
    assert.equal(harness.context.events.get("checkpoints.filesNotPutBack")?.length, 1);
  };

  it("tells which files a stopped restore couldn't put back, and in which folder they are, as it finishes later", async t => {
    await tellAsync(t, StopPoint.afterFirst(JournalRecordType.Cleaning));
  });

  it("tells it too when the restore stopped just before that folder moved out, or just after", async t => {
    await tellAsync(t, StopPoint.afterFirst(JournalRecordType.MovedOut));
    await tellAsync(t, StopPoint.atRemoval());
  });

  const stopAtCopyAsync = async (t: TestContext, type: JournalRecordType, action: string, restores: boolean): Promise<void> => {
    const run = await CheckpointsHarness.startAsync(t);
    const first = await PreparedRestore.prepareAsync(run);
    let journal: ScriptedJournal | undefined;
    await run.restoreAsync(await run.planAsync(first.checkpoint),
      await run.createServiceAsync(ServiceSeams.system.withJournals(file => journal = new ScriptedJournal(file, RestoreFolder.of(run).actionOf(action))).withoutHardLinks()));
    const at = journal?.appended.findLastIndex(u => u.type === type && !Object.isNull(u.step)) ?? -1;
    assert.ok(at > 0, type.value);

    for (const kept of [Number.POSITIVE_INFINITY, 1, 0]) {
      const harness = await CheckpointsHarness.startAsync(t);
      const prepared = await PreparedRestore.prepareAsync(harness);
      const plan = await harness.planAsync(prepared.checkpoint);
      const now = new Map(await harness.snapshotAsync());

      await StoppedRestore.stopAsync(harness, plan, StopPoint.after(at), action, true);
      const folder = RestoreFolder.of(harness);
      const stopped = RestoreFolder.presentOf((await folder.recordsAsync()).at(-1) ?? null);
      const copied = RestoreFolder.presentOf((await folder.scriptAsync()).steps[RestoreFolder.presentOf(stopped.step)]?.path ?? null);
      const copy = await lstat(folder.locationOf(copied), { bigint: true });
      assert.deepEqual([stopped.type, RestorePaths.fileIdOf(copy), copy.size], [type, stopped.fileId, 0n], type.value);
      const whole = restores ? new Map(prepared.saved) : now;
      const content = Buffer.from(RestoreFolder.presentOf(whole.get(copied) ?? null), "base64");
      const left = content.subarray(0, kept);
      const isWhole = left.length === content.length;
      await writeFile(folder.locationOf(copied), left);
      const finished = await harness.finishRestoreAsync();

      const ended = isWhole ? whole : new Map(now);
      if (!isWhole) {
        ended.set(copied, left.toString("base64")).set("Files not put back", null);
        for (let parent = path.posix.dirname(copied); parent !== "."; parent = path.posix.dirname(parent))
          ended.set(`Files not put back/${parent}`, null);
        ended.set(`Files not put back/${copied}`, RestoreFolder.presentOf(now.get(copied) ?? null));
      }
      assert.deepEqual([finished.outcome, finished.notPutBack.map(u => u.toJson())], [restores && isWhole ? FinishRestoreOutcome.Restored : FinishRestoreOutcome.RolledBack,
        isWhole ? [] : [new FilesNotPutBack("Files not put back", [copied]).toJson()]]);
      assert.deepEqual(new Map(await harness.snapshotAsync()), ended, `${type.value}, ${kept}`);
      await folder.assertCleanAsync();
    }
  };

  const copies = [
    { copy: "a restore placed", type: JournalRecordType.Placed, action: "none", restores: true },
    { copy: "a rollback returned", type: JournalRecordType.Returned, action: "loseStageOnPlaced", restores: false },
    { copy: "a rollback made again from the checkpoint taken before the restore", type: JournalRecordType.Made, action: "loseAsides", restores: false }
  ];
  for (const { copy, type, action, restores } of copies)
    it(`makes again a whole copy ${copy} on a volume without hard links when it stopped before its original went, and leaves one that holds nothing or only the start, with the earlier file beside it`, async t => {
      await stopAtCopyAsync(t, type, action, restores);
    });

  it("leaves a copy that a stop cut off where nothing was before, empty or only the start, and names it itself, in the result and the event", async t => {
    for (const left of ["", "the e"]) {
      const harness = await CheckpointsHarness.startAsync(t);
      await harness.writeAsync("new.txt", "the earlier text");
      const checkpoint = await harness.checkpointAsync(null);
      await rm(path.join(harness.folder, "new.txt"));
      await harness.writeAsync("other.txt", "another file");
      const plan = await harness.planAsync(checkpoint);
      const now = new Map(await harness.snapshotAsync());
      await StoppedRestore.stopAsync(harness, plan, StopPoint.afterFirst(JournalRecordType.Placed), "none", true);
      assert.equal(await harness.fileTextAsync("new.txt"), "");
      await writeFile(path.join(harness.folder, "new.txt"), left);

      const finished = await harness.finishRestoreAsync();

      const stayed = [new FilesNotPutBack(".", ["new.txt"]).toJson()];
      assert.deepEqual([finished.outcome, finished.notPutBack.map(u => u.toJson())], [FinishRestoreOutcome.RolledBack, stayed], left);
      assert.deepEqual(harness.context.events.get("checkpoints.filesNotPutBack"), [{ identity: CheckpointsHarness.identity, notPutBack: stayed }]);
      assert.deepEqual(new Map(await harness.snapshotAsync()), now.set("new.txt", Buffer.from(left).toString("base64")));
      await RestoreFolder.of(harness).assertCleanAsync();
    }
  });

  it("leaves nothing a stopped restore started running once it ends what the stopped restore's processes recorded", async t => {
    const { started } = await StoppedRun.stopAsync(t, StopPoint.before(1));
    const presence = ProcessPresence.create(process.platform);

    assert.notDeepEqual(started, []);
    assert.deepEqual(await Promise.all(started.map(async u => await presence.isRunningAsync(u))), started.map(() => false));
  });
});
