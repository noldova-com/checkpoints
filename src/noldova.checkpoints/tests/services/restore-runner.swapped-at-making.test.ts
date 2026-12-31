/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { cp, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { CaptureOutcome, RestoreOutcome } from "@noldova/checkpoints.protocol";

import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("leaves its own folder neither in another one that took the place as it was made nor in the restored one once that is back", async t => {
  const cases = [
    { name: "a fresh folder just before", isBefore: true, isFresh: true, isCopy: false },
    { name: "an older folder just before", isBefore: true, isFresh: false, isCopy: false },
    { name: "a fresh copy just after", isBefore: false, isFresh: true, isCopy: true },
    { name: "a copy into an older folder just after", isBefore: false, isFresh: false, isCopy: true }
  ];
  for (const { name, isBefore, isFresh, isCopy } of cases)
    await t.test(name, async u => {
      const folder = await SwappedFolder.prepareAsync(u);
      const { harness, plan, now, moved } = folder;
      let owned = 0;
      const swapAsync = async (): Promise<void> => {
        if (isFresh) {
          await rename(folder.other, path.join(harness.root, "older"));
          await rename(harness.folder, moved);
          await mkdir(harness.folder);
          await writeFile(path.join(harness.folder, "other.txt"), "of the other folder");
        }
        else
          await folder.swapAsync();
        if (isCopy)
          await cp(moved, harness.folder, { recursive: true });
        owned = (await readdir(harness.folder)).filter(v => SwappedFolder.isOwnFolder(v)).length;
      };
      const made = SwappedFolder.watchMaking(u, isBefore ? swapAsync : SwappedFolder.doNothingAsync, isBefore ? SwappedFolder.doNothingAsync : swapAsync);

      const result = await harness.restoreAsync(plan);

      const other = [["other.txt", Buffer.from("of the other folder").toString("base64")] as const, ...isCopy ? now : []];
      const there = other.toSorted(([v], [w]) => v < w ? -1 : 1);
      assert.deepEqual([result.outcome, result.before, made(), owned], [RestoreOutcome.MovedOn, null, 1, isBefore ? 0 : 1]);
      assert.deepEqual([(await harness.snapshotAsync()).toSorted(([v], [w]) => v < w ? -1 : 1), folder.isJournalThere], [there, true]);
      assert.equal((await harness.captureAsync(null)).outcome, CaptureOutcome.Captured);
      await folder.swapBackAsync();
      await harness.listAsync();
      assert.deepEqual([await harness.snapshotAsync(), (await readdir(folder.other)).some(v => SwappedFolder.isOwnFolder(v))], [now, false]);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
