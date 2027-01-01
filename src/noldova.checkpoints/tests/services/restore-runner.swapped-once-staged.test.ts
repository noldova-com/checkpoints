/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { BlobStager } from "../../src/services/blob-stager.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("touches nothing in another folder that took the place once the files were prepared, and removes them once the restored folder is back", async t => {
  const cases = [
    { name: "another folder", isCopy: false, outcome: RestoreOutcome.MovedOn },
    { name: "a copy with the prepared files in it", isCopy: true, outcome: RestoreOutcome.HeldUp }
  ];
  for (const { name, isCopy, outcome } of cases)
    await t.test(name, async u => {
      const folder = await SwappedFolder.prepareAsync(u);
      const { harness, plan, now, moved } = folder;
      const { stageAsync } = BlobStager.prototype;
      u.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...given: Parameters<typeof stageAsync>): Promise<void> {
        await stageAsync.apply(this, given);
        if (!isCopy)
          return await folder.swapAsync();
        await rename(harness.folder, moved);
        await cp(moved, harness.folder, { recursive: true });
      });

      assert.equal((await harness.restoreAsync(plan)).outcome, outcome);
      await harness.listAsync();

      const there = await harness.snapshotAsync();
      assert.deepEqual(there, isCopy ? await harness.snapshotAsync(moved) : [["other.txt", Buffer.from("of the other folder").toString("base64")]]);
      assert.deepEqual([(await readdir(moved)).some(v => SwappedFolder.isOwnFolder(v)), folder.isJournalThere], [true, true]);
      await rename(harness.folder, path.join(harness.root, "aside"));
      await rename(moved, harness.folder);
      await harness.listAsync();
      assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(path.join(harness.root, "aside"))], [now, there]);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
