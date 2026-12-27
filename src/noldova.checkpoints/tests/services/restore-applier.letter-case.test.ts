/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { link, mkdir, mkdtemp, readdir, realpath, rm, rmdir, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { PathKind, RestoreAction } from "@noldova/checkpoints.protocol";

import { RestoreFolderChangedException } from "../../src/exceptions/restore-folder-changed.exception.ts";
import { RestoreStepFailedException } from "../../src/exceptions/restore-step-failed.exception.ts";
import { FolderStore } from "../../src/models/folder-store.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreRun } from "../../src/models/restore-run.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";
import { ScriptStep } from "../../src/models/script-step.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { PathGuard } from "../../src/services/path-guard.ts";
import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { CaseFixture } from "../fixtures/case.fixture.ts";

describe("RestoreApplier and letter case", () => {
  const applier = new RestoreApplier(new FolderWalker(process.platform), process.platform, link);
  const folderAsync = async (t: TestContext, held: string): Promise<string> => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "restore-applier-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    const folder = path.join(root, "folder");
    await mkdir(path.join(folder, ...held.split("/")), { recursive: true });
    await mkdir(path.join(folder, "other"));
    return folder;
  };
  const runOfAsync = async (folder: string, create: readonly string[], remove: readonly string[], steps: readonly ScriptStep[] = [], folders: ReadonlyMap<string, string> = new Map()):
    Promise<RestoreRun> => {
    const store = new FolderStore(path.join(path.dirname(folder), "module"), "id");
    await mkdir(store.folder, { recursive: true });
    const script = new RestoreScript("r1", "01890a5d-ac96-774b-bcce-b302099a8057", "01890a5d-ac96-774b-bcce-b302099a8058", steps, create, remove, folders);
    return new RestoreRun(store, folder, script, new RestoreJournal(store.restoreFile), new PathGuard(folder, script.folders), new Map());
  };

  for (const { held, create } of [{ held: "Dir", create: "dir" }, { held: "\u03BF\u03C3", create: "\u039F\u03A3" }])
    it(`renames the folder to remove that a system that ignores case finds at the path, with the file in it (${held} to ${create})`, async t => {
      const folder = await folderAsync(t, held);
      await writeFile(path.join(folder, held, "x.txt"), "x");
      const run = await runOfAsync(folder, [create], ["other", held]);
      CaseFixture.ignoreCase(t);

      await applier.applyAsync(run, []);

      assert.deepEqual(run.journal.records.map(u => u.toJson()), [
        JournalRecord.ofPath(JournalRecordType.Created, create),
        JournalRecord.renamed(create, held),
        JournalRecord.ofPath(JournalRecordType.Removing, "other"),
        JournalRecord.ofPath(JournalRecordType.Removing, held)].map(u => u.toJson()));
      assert.deepEqual(await readdir(folder), [create]);
      assert.deepEqual(await readdir(path.join(folder, create)), ["x.txt"]);
    });

  it("uses a folder it doesn't remove under the case it has, where the system ignores case", async t => {
    const folder = await folderAsync(t, "Dir");
    const run = await runOfAsync(folder, ["dir"], ["other"]);
    CaseFixture.ignoreCase(t);

    await applier.applyAsync(run, []);

    assert.deepEqual(run.journal.records.map(u => u.toJson()),
      [JournalRecord.ofPath(JournalRecordType.Created, "dir"), JournalRecord.ofPath(JournalRecordType.Removing, "other")].map(u => u.toJson()));
    assert.deepEqual(await readdir(folder), ["Dir"]);
  });

  it("never places a file in a folder that took the place of one in the folder it renames, nor as it resumes", async t => {
    const folder = await folderAsync(t, "Dir/sub");
    const staging = path.join(folder, ".~r1");
    await mkdir(staging);
    await writeFile(path.join(staging, "0"), "c restored");
    const ids = new Map([["Dir", String(await RestorePaths.folderIdAsync(path.join(folder, "Dir")))], ["Dir/sub", "0:0"]]);
    const step = new ScriptStep(0, "dir/sub/c.txt", RestoreAction.Write, ".~r1/0", null, PathKind.File, "a".repeat(40), null);
    const create = ["dir", "dir/sub"];
    const remove = ["Dir/sub", "Dir"];
    CaseFixture.ignoreCase(t);
    const changed = new RestoreFolderChangedException("dir/sub/c.txt", "dir/sub");

    await assert.rejects(applier.applyAsync(await runOfAsync(folder, create, remove, [step], ids), []), changed);
    assert.deepEqual((await readdir(folder)).sort(), [".~r1", "dir", "other"]);
    await assert.rejects(applier.applyAsync(await runOfAsync(folder, create, remove, [step], ids),
      [JournalRecord.ofPath(JournalRecordType.Created, "dir"), JournalRecord.renamed("dir", "Dir")]), changed);

    assert.deepEqual(await readdir(path.join(folder, "dir", "sub")), []);
    assert.deepEqual(await readdir(staging), ["0"]);
  });

  for (const { what, thenAsync, left, fails } of [
    { what: "another program made first", thenAsync: (location: string): Promise<unknown> => mkdir(location), left: ["dir", "other"], fails: RestoreStepFailedException },
    { what: "another program removed before its id was read", thenAsync: (location: string): Promise<unknown> => rmdir(location), left: ["other"], fails: RestoreFolderChangedException }])
    it(`journals no folder as made that ${what}, where the one to rename is gone as it resumes`, async t => {
      const folder = await folderAsync(t, "Dir");
      await rmdir(path.join(folder, "Dir"));
      const run = await runOfAsync(folder, ["dir"], ["Dir"], [], new Map([["Dir", "0:0"]]));
      const { mkdir: makeAsync } = promises;
      const restore = (): void => {
        t.mock.restoreAll();
        syncBuiltinESMExports();
      };
      t.after(restore);
      t.mock.method(promises, "mkdir", async (...args: Parameters<typeof makeAsync>) => {
        restore();
        await makeAsync(...args);
        await thenAsync(String(args[0]));
      });
      syncBuiltinESMExports();

      await assert.rejects(applier.applyAsync(run, [JournalRecord.ofPath(JournalRecordType.Created, "dir"), JournalRecord.renamed("dir", "Dir")]), fails);

      assert.deepEqual(run.journal.records, []);
      assert.deepEqual((await readdir(folder)).sort(), left);
    });

  it("renames an empty folder to remove that a system that tells case apart doesn't find at the path", async t => {
    const folder = await folderAsync(t, "Dir");
    const run = await runOfAsync(folder, ["dir"], ["other", "Dir"]);
    CaseFixture.tellCase(t);

    await applier.applyAsync(run, []);

    assert.deepEqual(run.journal.records.map(u => u.type), [JournalRecordType.Created, JournalRecordType.Renamed, JournalRecordType.Removing, JournalRecordType.Removing]);
    assert.deepEqual(await readdir(folder), ["dir"]);
  });
});
