/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { SwappedFolder } from "../fixtures/swapped-folder.fixture.ts";

it("holds the folder up when it can't be read as the restore makes its own folder there, and ends once it can", async t => {
  const cases = [
    { name: "before it is made", isMade: false },
    { name: "right after it is made", isMade: true }
  ];
  for (const { name, isMade } of cases)
    await t.test(name, async u => {
      const folder = await SwappedFolder.prepareAsync(u);
      const { harness, plan, now } = folder;
      let isBack = false;
      const made = SwappedFolder.watchMaking(u, SwappedFolder.doNothingAsync, SwappedFolder.doNothingAsync);
      const isBroken = (): boolean => !isBack && (isMade ? made() > 0 : folder.isJournalThere);
      const { lstat } = promises;
      u.mock.method(promises, "lstat", async (...given: Parameters<typeof lstat>) => {
        if (String(given[0]) === harness.folder && isBroken())
          throw new FailureFixture("EIO: i/o error", "EIO");
        return await lstat(...given);
      });

      assert.equal((await harness.restoreAsync(plan)).outcome, RestoreOutcome.HeldUp);

      assert.deepEqual(harness.context.events.get("checkpoints.restoreHeldUp")?.at(-1), { identity: CheckpointsHarness.identity, paths: [] });
      assert.deepEqual([made(), folder.isJournalThere], [isMade ? 1 : 0, true]);
      assert.deepEqual((await harness.snapshotAsync()).filter(([v]) => !SwappedFolder.isOwnFolder(v)), now);
      isBack = true;
      await harness.listAsync();
      assert.deepEqual(await harness.snapshotAsync(), now);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
