/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { cp, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { it, type TestContext } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { BlobStager } from "../../src/services/blob-stager.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("writes no more files into a copy that took the restored folder's place while they were being prepared", async t => {
  const beforeTheFirst = (u: TestContext, swapAsync: () => Promise<void>): void => {
    const { stageAsync } = BlobStager.prototype;
    u.mock.method(BlobStager.prototype, "stageAsync", async function (this: BlobStager, ...given: Parameters<typeof stageAsync>): Promise<void> {
      await swapAsync();
      await stageAsync.apply(this, given);
    });
  };
  const afterTheFirst = (u: TestContext, swapAsync: () => Promise<void>): void => {
    const { open: openAsync } = promises;
    let opened = 0;
    u.mock.method(promises, "open", async (...given: Parameters<typeof openAsync>): ReturnType<typeof openAsync> => {
      const handle = await openAsync(...given);
      if (!SwappedFolder.isOwnFolder(path.dirname(String(given[0]))) || ++opened > 1)
        return handle;
      const closeAsync = handle.close.bind(handle);
      handle.close = async (): Promise<void> => {
        await closeAsync();
        await swapAsync();
      };
      return handle;
    });
  };
  const cases = [
    { name: "before the first file", watch: beforeTheFirst, outcome: RestoreOutcome.MovedOn, prepared: 0 },
    { name: "after the first file", watch: afterTheFirst, outcome: RestoreOutcome.HeldUp, prepared: 1 }
  ];
  for (const { name, watch, outcome, prepared } of cases)
    await t.test(name, async u => {
      const { harness, plan, now, moved } = await SwappedFolder.prepareAsync(u);
      const aside = path.join(harness.root, "aside");
      const ownAsync = async (location: string): Promise<readonly string[]> => (await readdir(location)).filter(v => SwappedFolder.isOwnFolder(v));
      let copied = 0;
      watch(u, async () => {
        await rename(harness.folder, moved);
        await cp(moved, harness.folder, { recursive: true });
        copied++;
      });

      assert.equal((await harness.restoreAsync(plan)).outcome, outcome);
      await harness.listAsync();

      const there = await harness.snapshotAsync();
      const own = await ownAsync(harness.folder);
      assert.deepEqual([copied, own.length, (await ownAsync(moved)).length], [1, prepared, 1]);
      for (const v of own)
        assert.equal((await readdir(path.join(harness.folder, v))).length, prepared);
      assert.deepEqual(there, prepared === 0 ? now : await harness.snapshotAsync(moved));
      await rename(harness.folder, aside);
      await rename(moved, harness.folder);
      await harness.listAsync();
      assert.deepEqual([await harness.snapshotAsync(), await harness.snapshotAsync(aside)], [now, there]);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
