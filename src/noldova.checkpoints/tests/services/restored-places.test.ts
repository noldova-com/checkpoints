/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { FolderStore } from "../../src/models/folder-store.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreRun } from "../../src/models/restore-run.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";
import { PathGuard } from "../../src/services/path-guard.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { RestoredPlaces } from "../../src/services/restored-places.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("RestoredPlaces", { concurrency: true }, () => {
  const folderAsync = async (t: TestContext): Promise<string> => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "places-")));
    t.after(async () => await rm(folder, { recursive: true, force: true }));
    return folder;
  };

  const renamedAsync = async (folder: string, oldPath: string, newPath: string, fileId: string): Promise<RestoredPlaces> => {
    const store = new FolderStore(path.join(folder, "module"), CheckpointsHarness.identity);
    await mkdir(store.folder, { recursive: true });
    const journal = new RestoreJournal(store.restoreFile);
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, CheckpointsHarness.unknownId, [], [], [], new Map([[oldPath, fileId]]));
    await journal.createAsync(script);
    await journal.appendAsync(JournalRecord.renamed(newPath, oldPath));
    return new RestoredPlaces(new RestoreRun(store, folder, script, journal, new PathGuard(folder, new Map()), new Map()));
  };

  it("finds a renamed folder that has its old name back by its file id", async t => {
    const folder = await folderAsync(t);
    await mkdir(path.join(folder, "Menu"));
    const places = await renamedAsync(folder, "Menu", "menu", RestorePaths.fileIdOf(await lstat(path.join(folder, "Menu"), { bigint: true })));

    assert.equal(await places.findAsync("menu/a.txt"), "Menu/a.txt");
  });

  it("finds a folder by the old name when the one with the file id is gone", async t => {
    const folder = await folderAsync(t);
    await mkdir(path.join(folder, "Menu"));
    const places = await renamedAsync(folder, "Menu", "menu", "0:1");

    assert.equal(await places.findAsync("menu/a.txt"), "Menu/a.txt");
  });

  it("finds nothing when no folder has either name, nor when the folder above is gone", async t => {
    const folder = await folderAsync(t);

    assert.equal(await (await renamedAsync(folder, "Menu", "menu", "0:1")).findAsync("menu/a.txt"), null);
    assert.equal(await (await renamedAsync(await folderAsync(t), "gone/Menu", "gone/menu", "0:1")).findAsync("gone/menu/a.txt"), null);
  });
});
