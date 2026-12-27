/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";

import { FolderStore } from "../../src/models/folder-store.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreRun } from "../../src/models/restore-run.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { PathGuard } from "../../src/services/path-guard.ts";
import { RestoreApplier } from "../../src/services/restore-applier.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { CaseFixture } from "../fixtures/case.fixture.ts";

describe("RestoreApplier, where the system ignores letter case", () => {
  const applier = new RestoreApplier(new FolderWalker(process.platform), process.platform, link);
  const runAsync = async (t: TestContext, held: string, create: string, remove: readonly string[]): Promise<RestoreRun> => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "restore-applier-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    const folder = path.join(root, "folder");
    const store = new FolderStore(path.join(root, "module"), "id");
    await mkdir(store.folder, { recursive: true });
    await mkdir(path.join(folder, held), { recursive: true });
    await mkdir(path.join(folder, "other"));
    await writeFile(path.join(folder, held, "x.txt"), "x");
    const script = new RestoreScript("r1", "01890a5d-ac96-774b-bcce-b302099a8057", "01890a5d-ac96-774b-bcce-b302099a8058", [], [create], remove, new Map());
    CaseFixture.ignoreCase(t);
    return new RestoreRun(store, folder, script, new RestoreJournal(store.restoreFile), new PathGuard(folder, script.folders), new Map());
  };

  for (const { held, create } of [{ held: "Dir", create: "dir" }, { held: "\u03BF\u03C3", create: "\u039F\u03A3" }])
    it(`renames the folder to remove that the system finds at the path, with the file in it (${held} to ${create})`, async t => {
      const run = await runAsync(t, held, create, ["other", held]);

      await applier.applyAsync(run, []);

      assert.deepEqual(run.journal.records.map(u => u.toJson()), [
        JournalRecord.ofPath(JournalRecordType.Created, create),
        JournalRecord.renamed(create, held),
        JournalRecord.ofPath(JournalRecordType.Removing, "other"),
        JournalRecord.ofPath(JournalRecordType.Removing, held)].map(u => u.toJson()));
      assert.deepEqual(await readdir(run.folder), [create]);
      assert.deepEqual(await readdir(path.join(run.folder, create)), ["x.txt"]);
    });

  it("uses a folder it doesn't remove under the case it has", async t => {
    const run = await runAsync(t, "Dir", "dir", ["other"]);

    await applier.applyAsync(run, []);

    assert.deepEqual(run.journal.records.map(u => u.toJson()),
      [JournalRecord.ofPath(JournalRecordType.Created, "dir"), JournalRecord.ofPath(JournalRecordType.Removing, "other")].map(u => u.toJson()));
    assert.deepEqual(await readdir(run.folder), ["Dir"]);
  });
});
