/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, promises } from "node:fs";
import { cp, lstat, mkdir, readdir, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import { RestoreOutcome, type RestorePlan } from "@noldova/checkpoints.protocol";

import { BlobStager } from "../../src/services/blob-stager.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestoreMark } from "../../src/services/restore-mark.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

describe("RestoreRunner in a folder that is replaced while the restore is prepared", () => {
  const makeFolder = mkdir;
  const removeFolder = rmdir;
  const readEntry = lstat;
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
  const isOwnFolder = (location: unknown): boolean => path.basename(String(location)).startsWith(".~");
  const watchMaking = (t: TestContext, beforeAsync: () => Promise<void>, afterAsync: () => Promise<void>): (() => number) => {
    let made = 0;
    t.mock.method(promises, "mkdir", async (...given: Parameters<typeof makeFolder>): Promise<string | undefined> => {
      if (!isOwnFolder(given[0]))
        return await makeFolder(...given);
      made++;
      await beforeAsync();
      const first = await makeFolder(...given);
      await afterAsync();
      return first;
    });
    syncBuiltinESMExports();
    t.after(() => {
      t.mock.restoreAll();
      syncBuiltinESMExports();
    });
    return () => made;
  };
  const doNothingAsync = async (): Promise<void> => await Promise.resolve();
  const journalOf = (harness: CheckpointsHarness): string => path.join(harness.store, "restore.json");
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
    const made = watchMaking(t, doNothingAsync, doNothingAsync);

    const result = await harness.restoreAsync(plan);

    assert.deepEqual([result.outcome, result.before, made()], [RestoreOutcome.MovedOn, null, 0]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved)], [["other.txt"], now]);
    assert.equal(existsSync(journalOf(harness)), false);
  });

  it("says the folder is missing when it was moved away then and nothing took its place", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    swapAtCreateAsync(t, async () => await rename(harness.folder, moved));

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.FolderMissing);

    assert.deepEqual([existsSync(harness.folder), await harness.snapshotAsync(moved), existsSync(journalOf(harness))], [false, now, false]);
  });

  it("removes its own folder again when the other one took the place just before it was made", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    const made = watchMaking(t, async () => await swapAsync(harness, moved), doNothingAsync);
    const staging = t.mock.method(BlobStager.prototype, "stageAsync");

    const result = await harness.restoreAsync(plan);

    assert.deepEqual([result.outcome, made(), staging.mock.callCount()], [RestoreOutcome.MovedOn, 1, 0]);
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved)], [["other.txt"], now]);
    assert.equal(existsSync(journalOf(harness)), false);
  });

  it("leaves the other folder alone when it took the place once the files were prepared, and removes them once the restored folder is back", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    const stageAsync = BlobStager.prototype.stageAsync;
    t.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...given: Parameters<typeof stageAsync>): Promise<void> {
      await stageAsync.apply(this, given);
      await swapAsync(harness, moved);
    });
    const marking = t.mock.method(RestoreMark, "writeAsync");

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

    assert.deepEqual([await readdir(harness.folder), marking.mock.callCount()], [["other.txt"], 0]);
    await rm(harness.folder, { recursive: true });
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("leaves a copy of the folder alone that took its place with the prepared files in it, and removes them from the restored one once it is back", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    const stageAsync = BlobStager.prototype.stageAsync;
    t.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...given: Parameters<typeof stageAsync>): Promise<void> {
      await stageAsync.apply(this, given);
      await rename(harness.folder, moved);
      await cp(moved, harness.folder, { recursive: true });
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);
    await harness.listAsync();

    const copied = await harness.snapshotAsync();
    assert.ok(copied.some(([t]) => t.startsWith(".~") && t.includes("/")));
    assert.deepEqual([copied, existsSync(journalOf(harness))], [await harness.snapshotAsync(moved), true]);
    await rename(harness.folder, path.join(harness.root, "copy"));
    await rename(moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(path.join(harness.root, "copy"))], [now, copied]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  it("removes its own folder from the other one later when another program holds it, and only from that one", async t => {
    const { harness, plan, moved } = await prepareAsync(t);
    const now = await harness.snapshotAsync();
    const away = path.join(harness.root, "away");
    let isHeld = true;
    watchMaking(t, async () => await swapAsync(harness, moved), doNothingAsync);
    t.mock.method(promises, "rmdir", async (...given: Parameters<typeof removeFolder>): Promise<void> => {
      if (isHeld && isOwnFolder(given[0]))
        throw new FailureFixture("EBUSY: resource busy or locked", "EBUSY");
      await removeFolder(...given);
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

    const [own = "", ...rest] = await readdir(harness.folder);
    assert.deepEqual([isOwnFolder(own), rest], [true, ["other.txt"]]);
    assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), { identity: CheckpointsHarness.identity, paths: [own] });
    isHeld = false;
    await rename(harness.folder, away);
    await harness.listAsync();
    assert.deepEqual([await readdir(away), existsSync(journalOf(harness))], [[own, "other.txt"], true]);
    await rename(away, harness.folder);
    await harness.listAsync();
    assert.deepEqual([await readdir(harness.folder), await harness.snapshotAsync(moved)], [["other.txt"], now]);
    await RestoreFolder.of(harness).assertCleanAsync();
  });

  for (const { isMade, name } of [
    { isMade: false, name: "holds the folder up when it can't be read before the restore makes its own folder there, and ends once it can" },
    { isMade: true, name: "holds the folder up when it can't be read right after the restore made its own folder there, and ends once it can" }
  ])
    it(name, async t => {
      const { harness, plan } = await prepareAsync(t);
      const now = await harness.snapshotAsync();
      let isBroken = false;
      const breakAsync = async (): Promise<void> => {
        isBroken = true;
        await Promise.resolve();
      };
      if (!isMade)
        swapAtCreateAsync(t, breakAsync);
      const made = watchMaking(t, doNothingAsync, breakAsync);
      t.mock.method(promises, "lstat", async (...given: Parameters<typeof readEntry>) => {
        if (isBroken && String(given[0]) === harness.folder)
          throw new FailureFixture("EIO: i/o error", "EIO");
        return await readEntry(...given);
      });

      assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

      assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), { identity: CheckpointsHarness.identity, paths: [] });
      assert.deepEqual([made(), existsSync(journalOf(harness))], [isMade ? 1 : 0, true]);
      assert.deepEqual((await harness.snapshotAsync()).filter(([t]) => !isOwnFolder(t)), now);
      isBroken = false;
      await harness.listAsync();
      assert.deepEqual(await harness.snapshotAsync(), now);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
