/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, promises } from "node:fs";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { RestoreOutcome, type RestorePlan } from "@noldova/checkpoints.protocol";

import { BlobStager } from "../../src/services/blob-stager.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

describe("RestoreRunner in a folder that is replaced while the restore is prepared", () => {
  const makeFolder = mkdir;
  const prepareAsync = async (t: TestContext): Promise<{ readonly harness: CheckpointsHarness; readonly plan: RestorePlan; readonly moved: string }> => {
    const harness = await CheckpointsHarness.startAsync(t);
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    return { harness, plan: await harness.planAsync(checkpoint), moved: path.join(harness.root, "moved") };
  };
  const swapAsync = async ({ folder }: CheckpointsHarness, moved: string): Promise<void> => {
    await rename(folder, moved);
    await makeFolder(folder);
    await writeFile(path.join(folder, "other.txt"), "of the other folder");
  };
  const swapAtCreateAsync = (t: TestContext, changeAsync: () => Promise<void>): void => {
    const createAsync = RestoreJournal.prototype.createAsync;
    t.mock.method(RestoreJournal.prototype, "createAsync", async function (this: RestoreJournal, ...given: Parameters<typeof createAsync>): Promise<void> {
      await createAsync.apply(this, given);
      await changeAsync();
    });
  };

  it("writes nothing into another folder that took its place while the journal was created, and says the folder changed", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    swapAtCreateAsync(t, async () => await swapAsync(harness, moved));

    const result = await harness.restoreAsync(plan);

    assert.deepEqual([result.outcome, result.before], [RestoreOutcome.MovedOn, null]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved)], [["other.txt"], now]);
    assert.equal(existsSync(path.join(harness.store, "restore.json")), false);
  });

  it("says the folder is missing when it was moved away then and nothing took its place", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    swapAtCreateAsync(t, async () => await rename(harness.folder, moved));

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.FolderMissing);

    assert.deepEqual([existsSync(harness.folder), await harness.snapshotAsync(moved), existsSync(path.join(harness.store, "restore.json"))], [false, now, false]);
  });

  it("removes its own folder again when the other one took the place just before it was made", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    let made = 0;
    const making = t.mock.method(promises, "mkdir", async (...given: Parameters<typeof makeFolder>): Promise<string | undefined> => {
      if (path.basename(String(given[0])).startsWith(".~") && made++ === 0)
        await swapAsync(harness, moved);
      return await makeFolder(...given);
    });
    syncBuiltinESMExports();
    t.after(() => {
      making.mock.restore();
      syncBuiltinESMExports();
    });

    const result = await harness.restoreAsync(plan);

    assert.deepEqual([result.outcome, made], [RestoreOutcome.MovedOn, 1]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved)], [["other.txt"], now]);
    assert.equal(existsSync(path.join(harness.store, "restore.json")), false);
  });

  it("leaves the other folder alone when it took the place once the files were prepared, and removes them once the restored folder is back", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    const stageAsync = BlobStager.prototype.stageAsync;
    t.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...given: Parameters<typeof stageAsync>): Promise<void> {
      await stageAsync.apply(this, given);
      await swapAsync(harness, moved);
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

    assert.deepEqual(await readdir(harness.folder), ["other.txt"]);
    await rm(harness.folder, { recursive: true });
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  });
});
