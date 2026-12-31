/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { RestorePaths } from "../../src/services/restore-paths.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldRemoval } from "../fixtures/held-removal.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";

it("names a file saved where nothing was before the restore also when it is a hard link to one saved at another path, but not when the system only finds that one there too", async t => {
  for (const { name, isOwnName } of [{ name: "a hard link", isOwnName: true }, { name: "another spelling of the name", isOwnName: false }])
    await t.test(name, async u => {
      const harness = await CheckpointsHarness.startAsync(u);
      await harness.writeAsync("a.txt", "a");
      await harness.writeAsync("b.txt", "b");
      const checkpoint = await harness.checkpointAsync(null);
      await harness.writeAsync("a.txt", "a, changed");
      await rm(path.join(harness.folder, "b.txt"));
      const plan = await harness.planAsync(checkpoint);
      const [saved, linked] = [path.join(harness.folder, "a.txt"), path.join(harness.folder, "b.txt")];
      const { hasExactNameAsync } = RestorePaths;
      u.mock.method(RestorePaths, "hasExactNameAsync", async (location: string) => (isOwnName || location !== linked) && await hasExactNameAsync(location));
      HeldRemoval.failOncePlaced(u, async () => {
        await HeldRemoval.replaceAsync(saved);
        await rm(linked);
        await link(saved, linked);
      });

      const result = await harness.restoreAsync(plan);

      assert.equal(result.outcome, RestoreOutcome.RolledBack);
      assert.deepEqual(result.notPutBack.map(v => v.toJson()), [{ folder: "Files not put back", paths: ["a.txt"] }, ...(isOwnName ? [{ folder: ".", paths: ["b.txt"] }] : [])]);
      assert.deepEqual(await Promise.all([saved, linked].map(async v => await readFile(v, "utf8"))), ["saved meanwhile", "saved meanwhile"]);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
