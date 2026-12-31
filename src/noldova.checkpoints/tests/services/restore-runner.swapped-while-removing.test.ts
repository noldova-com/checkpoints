/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { cp, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { it, type TestContext } from "node:test";

import { FinishRestoreOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("removes its own folder from the other one only while both are the ones it knows, and goes on trying until then", async t => {
  // Restores while the other folder takes the place, and refuses to remove the restore's own folder there, at the first try or as long as it is held.
  const holdAsync = async (u: TestContext, isHeld: () => boolean,
    meanwhile: (own: string, folder: SwappedFolder) => Promise<void>): Promise<{ readonly folder: SwappedFolder; readonly own: string }> => {
    const folder = await SwappedFolder.prepareAsync(u);
    const { harness, plan } = folder;
    folder.age();
    let own = "";
    SwappedFolder.watchMaking(u, async () => await folder.swapAsync(), SwappedFolder.doNothingAsync);
    const { rmdir } = promises;
    u.mock.method(promises, "rmdir", async (...given: Parameters<typeof rmdir>): Promise<void> => {
      if (SwappedFolder.isOwnFolder(given[0]) && (own === "" || isHeld())) {
        const isFirst = own === "";
        own = path.basename(String(given[0]));
        if (isFirst)
          await meanwhile(String(given[0]), folder);
        throw new FailureFixture("EBUSY: resource busy or locked", "EBUSY");
      }
      await rmdir(...given);
    });

    assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

    assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), { identity: CheckpointsHarness.identity, paths: [own] });
    assert.deepEqual([await harness.snapshotAsync(folder.moved), folder.isJournalThere], [folder.now, true]);
    return { folder, own };
  };
  const endAsync = async (folder: SwappedFolder): Promise<void> => {
    await folder.harness.listAsync();
    assert.deepEqual([await readdir(folder.harness.folder), folder.isJournalThere], [["other.txt"], false]);
  };

  await t.test("another program holds it", async u => {
    let isHeld = true;
    const { folder, own } = await holdAsync(u, () => isHeld, SwappedFolder.doNothingAsync);
    const { harness, now, other } = folder;
    isHeld = false;
    await rename(harness.folder, other);
    await harness.listAsync();
    assert.equal(folder.isJournalThere, true);
    await rename(folder.moved, harness.folder);
    await harness.listAsync();
    assert.deepEqual([await harness.snapshotAsync(), await readdir(other), folder.isJournalThere], [now, [own, "other.txt"], true]);
    await folder.swapAsync();
    await endAsync(folder);
  });

  await t.test("a copy of the other folder took its place between two tries", async u => {
    const { folder, own } = await holdAsync(u, () => false, async (_, { harness, other }) => {
      await rename(harness.folder, other);
      await cp(other, harness.folder, { recursive: true });
    });
    const { harness, other } = folder;
    assert.deepEqual([await readdir(harness.folder), await readdir(other)], [[own, "other.txt"], [own, "other.txt"]]);
    await rm(harness.folder, { recursive: true });
    await rename(other, harness.folder);
    await endAsync(folder);
  });

  await t.test("a folder of that name took its place between two tries", async u => {
    const { folder, own } = await holdAsync(u, () => false, async (location, { harness }) => {
      await rename(location, path.join(harness.root, "aside"));
      await mkdir(location);
    });
    const { harness } = folder;
    assert.deepEqual(await readdir(harness.folder), [own, "other.txt"]);
    await rm(path.join(harness.folder, own), { recursive: true });
    await rename(path.join(harness.root, "aside"), path.join(harness.folder, own));
    await endAsync(folder);
  });

  await t.test("a file is in it until the person deletes both", async u => {
    const { folder, own } = await holdAsync(u, () => false, async location => await writeFile(path.join(location, "new.txt"), "new"));
    const { harness } = folder;
    assert.deepEqual(await readdir(path.join(harness.folder, own)), ["new.txt"]);
    await rm(path.join(harness.folder, own), { recursive: true });
    await endAsync(folder);
  });

  await t.test("the person finishes the restore with the restored folder back", async u => {
    const { folder, own } = await holdAsync(u, () => true, SwappedFolder.doNothingAsync);
    const { harness, now, other } = folder;
    await folder.swapBackAsync();
    assert.equal((await harness.finishRestoreAsync()).outcome, FinishRestoreOutcome.RolledBack);
    assert.deepEqual([await harness.snapshotAsync(), await readdir(other), folder.isJournalThere], [now, [own, "other.txt"], false]);
  });
});
