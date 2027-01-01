/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { PathKind, RestoreAction } from "@noldova/checkpoints.protocol";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";

import { FolderStore } from "../../src/models/folder-store.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreRun } from "../../src/models/restore-run.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";
import { ScriptStep } from "../../src/models/script-step.ts";
import type { StagedBlob } from "../../src/models/staged-blob.ts";
import { BlobStager } from "../../src/services/blob-stager.ts";
import { EntryReader } from "../../src/services/entry.reader.ts";
import { FolderFileReader } from "../../src/services/folder-file.reader.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import type { GitRunner } from "../../src/services/git-runner.ts";
import { ObjectReader } from "../../src/services/object.reader.ts";
import { PathGuard } from "../../src/services/path-guard.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { RestoreRollback } from "../../src/services/restore-rollback.ts";
import { SideLoader } from "../../src/services/side-loader.ts";
import { TreeLister } from "../../src/services/tree-lister.ts";
import { AccessFixture } from "../fixtures/access.fixture.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRollback } from "../fixtures/prepared-rollback.fixture.ts";

class RemovedOnceStaged extends BlobStager {
  public override async stageAsync(store: FolderStore, blobs: readonly StagedBlob[], checkAsync: () => Promise<unknown>): Promise<void> {
    await super.stageAsync(store, blobs, checkAsync);
    await Promise.all(blobs.map(t => rm(t.location)));
  }
}

describe("RestoreRollback", { concurrency: true }, () => {
  const prepareAsync = async (t: TestContext, first: string = "a.txt", changeBeforeAsync: (harness: CheckpointsHarness) => Promise<void> = async () => undefined):
    Promise<PreparedRollback> => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync(first, "a moved aside");
    await harness.writeAsync("b.txt", "b moved aside");
    await changeBeforeAsync(harness);
    const before = await harness.checkpointAsync("Before restore");
    for (const moved of [first, "b.txt"])
      await rm(path.join(harness.folder, ...moved.split("/")), { recursive: true, force: true });
    await mkdir(path.join(harness.folder, ".~r1"));
    await writeFile(path.join(harness.folder, ".~r1", "0.old"), "a moved aside");
    await writeFile(path.join(harness.folder, ".~r1", "1.old"), "b moved aside");
    const steps = [
      new ScriptStep(0, first, RestoreAction.Delete, null, ".~r1/0.old", null, null, null),
      new ScriptStep(1, "b.txt", RestoreAction.Delete, null, ".~r1/1.old", null, null, null)
    ];
    const store = new FolderStore(harness.context.moduleFolder, CheckpointsHarness.identity);
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, before.id, steps, [], [], new Map());
    return new PreparedRollback(harness, new RestoreRun(store, harness.folder, script, new RestoreJournal(store.restoreFile), new PathGuard(harness.folder, new Map()), new Map()));
  };
  const records = [JournalRecord.Applying, JournalRecord.ofStep(JournalRecordType.Aside, 0), JournalRecord.ofStep(JournalRecordType.Aside, 1)];
  const rollbackOfAsync = async (harness: CheckpointsHarness, log: FakeModuleLog = new FakeModuleLog(), stagerOf: (git: GitRunner) => BlobStager = git => new BlobStager(git)):
    Promise<RestoreRollback> => {
    const git = await harness.createGitRunnerAsync();
    const loader = new SideLoader(new ObjectReader(git), new TreeLister(git), new FolderWalker(process.platform), new EntryReader(process.platform));
    return new RestoreRollback(loader, stagerOf(git), log, link);
  };
  const goneAsync = async (t: TestContext, changeBeforeAsync: (harness: CheckpointsHarness) => Promise<void> = async () => undefined): Promise<PreparedRollback> => {
    const prepared = await prepareAsync(t, "a.txt", changeBeforeAsync);
    await rm(path.join(prepared.harness.folder, ".~r1"), { recursive: true });
    return prepared;
  };
  const notStaged = (reason: string): string =>
    `The rollback of a restore of the folder ${CheckpointsHarness.identity} couldn't stage again the files another program removed from what it moved aside: ${reason}`;

  it("counts an undo that fails for any reason as its path's, and goes on with the others", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const { harness, run } = await prepareAsync(t, "x/a.txt");
    const rollback = await rollbackOfAsync(harness);
    let failed: readonly string[] = [];

    await AccessFixture.whileReadOnlyAsync(path.join(harness.folder, "x"), async () => {
      failed = await rollback.rollBackAsync(run, records);
    });

    assert.deepEqual(failed, ["x/a.txt"]);
    assert.deepEqual((await readdir(harness.folder)).sort(), [".~r1", "b.txt", "x"]);
    assert.deepEqual(await readdir(path.join(harness.folder, ".~r1")), ["0.old"]);
  });

  it("leaves a folder that took the place of the one it renamed under the name it has", async t => {
    const { harness, run } = await prepareAsync(t);
    await harness.writeAsync("Dir/x.txt", "x");
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, run.script.steps, ["Dir"], ["dir"], new Map([["dir", "0:0"]]));
    const renamed = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, script.folders), new Map());

    const failed = await (await rollbackOfAsync(harness)).rollBackAsync(renamed, [...records, JournalRecord.renamed("Dir", "dir")]);

    assert.deepEqual(failed, []);
    assert.deepEqual((await readdir(harness.folder)).sort(), ["Dir", "a.txt", "b.txt"]);
  });

  it("leaves a folder that took the place of the one it renamed or of one it made after all, empty or not, and removes the one it made", async t => {
    const planned = [JournalRecord.ofPath(JournalRecordType.Created, "Dir"), JournalRecord.renamed("Dir", "dir")];
    const undoAsync = async (madeOf: (fileId: string) => readonly JournalRecord[], isEmpty: boolean): Promise<boolean> => {
      const { harness, run } = await prepareAsync(t);
      const location = path.join(harness.folder, "Dir");
      await mkdir(location);
      if (!isEmpty)
        await writeFile(path.join(location, "x.txt"), "x");
      const fileId = RestorePaths.fileIdOf(await lstat(location, { bigint: true }));
      const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, run.script.steps, ["Dir"], ["dir"], new Map([["dir", "0:0"]]));
      const resumed = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, script.folders), new Map());

      assert.deepEqual(await (await rollbackOfAsync(harness)).rollBackAsync(resumed, [...records, ...planned, ...madeOf(fileId)]), []);

      const isLeft = await RestorePaths.folderIdAsync(location) === fileId;
      assert.deepEqual((await readdir(harness.folder)).sort(), [...(isLeft ? ["Dir"] : []), "a.txt", "b.txt"]);
      return isLeft;
    };

    for (const isEmpty of [true, false]) {
      assert.equal(await undoAsync(() => [], isEmpty), true);
      assert.equal(await undoAsync(() => [JournalRecord.created("Dir", "0:1")], isEmpty), true);
      assert.equal(await undoAsync(u => [JournalRecord.created("Dir", u)], isEmpty), !isEmpty);
    }
  });

  it("removes a file or a cut-off copy it put in place that holds only what it wrote, and leaves one that holds anything else", async t => {
    const { harness, run } = await prepareAsync(t);
    const stage = path.join(harness.folder, ".~r1", "0");
    const placed = path.join(harness.folder, "c.txt");
    await writeFile(stage, "put back");
    const step = new ScriptStep(0, "c.txt", RestoreAction.Write, ".~r1/0", null, PathKind.File, await FolderFileReader.objectIdOfAsync(stage, false), null);
    const rollback = await rollbackOfAsync(harness);
    const undoAsync = async (content: string, isStaged: boolean): Promise<readonly [readonly string[], boolean]> => {
      await mkdir(path.dirname(stage), { recursive: true });
      await (isStaged ? writeFile(stage, "put back") : rm(stage, { force: true }));
      await writeFile(placed, content);
      const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, [step], [], [], new Map());
      const copied = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, new Map()), new Map());
      const fileId = RestorePaths.fileIdOf(await lstat(placed, { bigint: true }));
      const failed = await rollback.rollBackAsync(copied, [JournalRecord.Applying, JournalRecord.ofFile(JournalRecordType.Placed, 0, fileId)]);
      return [failed, (await readdir(harness.folder)).includes("c.txt")];
    };

    assert.deepEqual(await undoAsync("put back", false), [[], false]);
    assert.deepEqual(await undoAsync("put", true), [[], false]);
    assert.deepEqual(await undoAsync("", false), [[], false]);
    assert.deepEqual(await undoAsync("put", false), [[], true]);
    assert.deepEqual(await undoAsync("put back, changed", true), [[], true]);
    assert.equal(await readFile(placed, "utf8"), "put back, changed");
  });

  it("leaves an empty file that has the file id the journal recorded for a link it put in place", async t => {
    const { harness, run } = await prepareAsync(t);
    const placed = path.join(harness.folder, "link");
    await writeFile(placed, "");
    const step = new ScriptStep(0, "link", RestoreAction.Write, ".~r1/0", null, PathKind.Link, CheckpointsHarness.unknownId, null);
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, [step], [], [], new Map());
    const linked = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, new Map()), new Map());
    const fileId = RestorePaths.fileIdOf(await lstat(placed, { bigint: true }));

    const failed = await (await rollbackOfAsync(harness)).rollBackAsync(linked, [JournalRecord.Applying, JournalRecord.ofFile(JournalRecordType.Placed, 0, fileId)]);

    assert.deepEqual(failed, []);
    assert.equal(await readFile(placed, "utf8"), "");
  });

  const holdPlacedAsync = async (t: TestContext, moved: string, placed: string): Promise<void> => {
    const { harness, run } = await prepareAsync(t, moved);
    const location = path.join(harness.folder, ...placed.split("/"));
    await rm(path.join(harness.folder, ".~r1", "1.old"));
    await mkdir(path.dirname(location), { recursive: true });
    await writeFile(location, "put in place");
    const steps = [
      new ScriptStep(0, moved, RestoreAction.Delete, null, ".~r1/0.old", null, null, null),
      new ScriptStep(1, placed, RestoreAction.Write, ".~r1/1", null, PathKind.File, await FolderFileReader.objectIdOfAsync(location, false), null)
    ];
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, steps, [], [], new Map());
    const held = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, new Map()), new Map());
    const undone = [JournalRecord.Applying, JournalRecord.ofStep(JournalRecordType.Aside, 0),
      ...(path.posix.dirname(placed) === moved ? [JournalRecord.ofPath(JournalRecordType.Created, moved)] : []),
      JournalRecord.ofFile(JournalRecordType.Placed, 1, RestorePaths.fileIdOf(await lstat(location, { bigint: true })))];
    const rollback = await rollbackOfAsync(harness);
    let failed: readonly string[] = [];

    await AccessFixture.denyRemovingAsync(path.dirname(location));
    try {
      failed = await rollback.rollBackAsync(held, undone);
    }
    finally {
      await AccessFixture.allowRemovingAsync(path.dirname(location));
    }

    assert.deepEqual(failed, [...new Set([placed, moved])]);
    assert.deepEqual(await readdir(path.join(harness.folder, ".~r1")), ["0.old"]);
    assert.deepEqual(await rollback.rollBackAsync(held, undone), []);
    assert.deepEqual(await readdir(harness.folder), ["x"]);
    assert.equal(await readFile(path.join(harness.folder, ...moved.split("/")), "utf8"), "a moved aside");
  };

  it("waits with an item while the file the restore put at its path can't be removed, and moves it back once it can", { skip: AccessFixture.isRoot ? "root writes past any file mode" : false }, async t => {
    await holdPlacedAsync(t, "x/a.txt", "x/a.txt");
  });

  it("waits with an item while a file the restore put in a folder at its path can't be removed, and moves it back once it can", { skip: AccessFixture.isRoot ? "root writes past any file mode" : false }, async t => {
    await holdPlacedAsync(t, "x", "x/y.txt");
  });

  it("waits with an item whose folder it couldn't move back yet, rather than take the folder's path as another's", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const { harness, run } = await prepareAsync(t, "x/a.txt");
    await rm(path.join(harness.folder, "x"), { recursive: true });
    await rm(path.join(harness.folder, ".~r1", "1.old"));
    await mkdir(path.join(harness.folder, ".~r1", "1.old"));
    const steps = [new ScriptStep(0, "x/a.txt", RestoreAction.Delete, null, ".~r1/0.old", null, null, null), new ScriptStep(1, "x", RestoreAction.Delete, null, ".~r1/1.old", null, null, null)];
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, run.script.before, steps, [], [], new Map());
    const nested = new RestoreRun(run.store, harness.folder, script, new RestoreJournal(run.store.restoreFile), new PathGuard(harness.folder, new Map()), new Map());
    const rollback = await rollbackOfAsync(harness);
    let failed: readonly string[] = [];

    await AccessFixture.whileReadOnlyAsync(harness.folder, async () => {
      failed = await rollback.rollBackAsync(nested, records);
    });

    assert.deepEqual(failed, ["x", "x/a.txt"]);
    assert.deepEqual((await readdir(path.join(harness.folder, ".~r1"))).sort(), ["0.old", "1.old"]);
    assert.deepEqual(await rollback.rollBackAsync(nested, records), []);
    assert.deepEqual((await readdir(harness.folder)).sort(), ["x"]);
    assert.equal(await readFile(path.join(harness.folder, "x", "a.txt"), "utf8"), "a moved aside");
  });

  it("finishes moving back an item whose move stopped before its moved-aside name went", async t => {
    const { harness, run } = await prepareAsync(t);
    await link(path.join(harness.folder, ".~r1", "0.old"), path.join(harness.folder, "a.txt"));

    assert.deepEqual(await (await rollbackOfAsync(harness)).rollBackAsync(run, records), []);
    assert.deepEqual((await readdir(harness.folder)).sort(), ["a.txt", "b.txt"]);
    assert.equal(await readFile(path.join(harness.folder, "a.txt"), "utf8"), "a moved aside");
  });

  it("logs why it couldn't stage again the items another program removed, and counts each as its path's", async t => {
    const { harness, run } = await goneAsync(t);
    const log = new FakeModuleLog();
    const record = (await harness.gitAsync(["hash-object", "-w", "--stdin"], "{\"formatVersion\":99}")).toString("utf8").trim();
    const tree = (await harness.gitAsync(["mktree"], `100644 blob ${record}\tcheckpoint.json\n`)).toString("utf8").trim();
    await harness.gitAsync(["update-ref", `refs/checkpoints/${run.script.before}`, tree]);

    const failed = await (await rollbackOfAsync(harness, log)).rollBackAsync(run, records);

    assert.deepEqual(failed, ["b.txt", "a.txt"]);
    assert.deepEqual(CheckpointsContext.messagesOf(log),
      [notStaged("The checkpoints store's checkpoint.json can't be read: its format version is 99, which this version of the module doesn't read.")]);
  });

  it("counts each removed item as its path's, and logs why, when the checkpoint taken before the restore is gone", async t => {
    const { harness, run } = await goneAsync(t);
    const log = new FakeModuleLog();
    await harness.gitAsync(["update-ref", "-d", `refs/checkpoints/${run.script.before}`]);

    assert.deepEqual(await (await rollbackOfAsync(harness, log)).rollBackAsync(run, records), ["b.txt", "a.txt"]);
    assert.deepEqual(CheckpointsContext.messagesOf(log), [notStaged("the checkpoint taken before the restore is gone")]);
  });

  it("counts each removed item as its path's, and logs why, when the checkpoint taken before the restore holds no file content for it", async t => {
    const withoutFile = async (harness: CheckpointsHarness): Promise<void> => await rm(path.join(harness.folder, "b.txt"));
    const asEmptyFolder = async (harness: CheckpointsHarness): Promise<void> => {
      await withoutFile(harness);
      await mkdir(path.join(harness.folder, "b.txt"));
    };
    for (const changeBeforeAsync of [withoutFile, asEmptyFolder]) {
      const { harness, run } = await goneAsync(t, changeBeforeAsync);
      const log = new FakeModuleLog();

      assert.deepEqual(await (await rollbackOfAsync(harness, log)).rollBackAsync(run, records), ["b.txt", "a.txt"]);
      assert.deepEqual(CheckpointsContext.messagesOf(log), [notStaged("the checkpoint taken before the restore holds no file content for b.txt")]);
    }
  });

  it("logs each removed item whose staged file is missing, and counts it as its path's", async t => {
    const { harness, run } = await goneAsync(t);
    const log = new FakeModuleLog();

    const failed = await (await rollbackOfAsync(harness, log, git => new RemovedOnceStaged(git))).rollBackAsync(run, records);

    assert.deepEqual(failed, ["b.txt", "a.txt"]);
    assert.deepEqual(CheckpointsContext.messagesOf(log), ["b.txt", "a.txt"].map(u =>
      `The rollback of a restore of the folder ${CheckpointsHarness.identity} couldn't undo its change to ${u}, which stays changed: The restore couldn't change ${u}: its staged file is missing`));
  });
});
