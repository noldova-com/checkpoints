/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { FilesNotPutBack } from "@noldova/checkpoints.protocol";

import { FolderStore } from "../../src/models/folder-store.ts";
import { RestoreRun } from "../../src/models/restore-run.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";
import { PathGuard } from "../../src/services/path-guard.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestoreLeftovers } from "../../src/services/restore-leftovers.ts";
import { RestoreMark } from "../../src/services/restore-mark.ts";
import { AccessFixture } from "../fixtures/access.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("RestoreLeftovers", { concurrency: true }, () => {
  const runAsync = async (t: TestContext): Promise<RestoreRun> => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "leftovers-")));
    t.after(async () => await rm(folder, { recursive: true, force: true }));
    const store = new FolderStore(path.join(folder, "module"), CheckpointsHarness.identity);
    await mkdir(store.folder, { recursive: true });
    const journal = new RestoreJournal(store.restoreFile);
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, CheckpointsHarness.unknownId, [], [], [], new Map());
    await journal.createAsync(script);
    const run = new RestoreRun(store, folder, script, journal, new PathGuard(folder, new Map()), new Map());
    await mkdir(path.join(folder, ".~r1"));
    return run;
  };

  const movedOutAsync = async (t: TestContext): Promise<RestoreRun> => {
    const run = await runAsync(t);
    for (const [name, relativePath] of [["1", "b/c.txt"], ["2", "a.txt"]] as const) {
      await writeFile(run.locationOf(`.~r1/${name}`), name);
      await RestoreLeftovers.keepAsync(run, relativePath, run.locationOf(`.~r1/${name}`));
    }
    await RestoreLeftovers.endAsync(run, true);
    return run;
  };

  it("lists the folder that moved out and the files in it, and still knows each as kept", async t => {
    const run = await movedOutAsync(t);

    assert.deepEqual(await RestoreLeftovers.listAsync(run), [new FilesNotPutBack("Files not put back", ["a.txt", "b/c.txt"])]);
    assert.deepEqual([await RestoreLeftovers.isKeptAsync(run, "b/c.txt"), await RestoreLeftovers.isKeptAsync(run, "c.txt")], [true, false]);
  });

  it("lists no folder that is gone, nor another one at its path", async t => {
    const run = await movedOutAsync(t);
    await rename(run.locationOf("Files not put back"), run.locationOf("elsewhere"));
    assert.deepEqual(await RestoreLeftovers.listAsync(run), []);

    await mkdir(run.locationOf("Files not put back"));
    assert.deepEqual(await RestoreLeftovers.listAsync(run), []);
  });

  it("removes the restore's mark, whole or cut off, and keeps one that another program wrote to", async t => {
    const whole = await runAsync(t);
    await RestoreMark.writeAsync(whole);
    await RestoreLeftovers.endAsync(whole, true);
    const cutOff = await runAsync(t);
    await writeFile(RestoreMark.locationOf(cutOff.folder, cutOff.script), "");
    await RestoreLeftovers.endAsync(cutOff, false);
    const changed = await runAsync(t);
    await RestoreMark.writeAsync(changed);
    await writeFile(RestoreMark.locationOf(changed.folder, changed.script), "another program's");
    await RestoreLeftovers.endAsync(changed, true);

    assert.deepEqual([await readdir(whole.folder), await readdir(cutOff.folder), (await readdir(changed.folder)).sort()], [["module"], ["module"], ["Files not put back", "module"]]);
    assert.equal(await readFile(changed.locationOf("Files not put back/mark"), "utf8"), "another program's");
  });

  it("names a folder it can't list, without its files", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const run = await movedOutAsync(t);

    await AccessFixture.whileDeniedAsync(run.locationOf("Files not put back"), async () => {
      assert.deepEqual(await RestoreLeftovers.listAsync(run), [new FilesNotPutBack("Files not put back", [])]);
    });
  });
});
