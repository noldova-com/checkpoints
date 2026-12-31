/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RestoreOutcome } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ShortWrites } from "../fixtures/short-writes.fixture.ts";

describe("RestoreRunner's short writes", () => {
  it("restores every file whole when each write takes only half of what it is given", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("notes.txt", "the whole text of the notes");
    const { checkpoint, saved } = await PreparedRestore.prepareAsync(harness);
    await harness.writeAsync("notes.txt", "changed");
    const plan = await harness.planAsync(checkpoint);
    await ShortWrites.startAsync(t, u => Math.ceil(u.length / 2));

    const result = await harness.restoreAsync(plan);

    assert.equal(result.outcome, RestoreOutcome.Restored);
    assert.deepEqual(new Map(await harness.snapshotAsync()), new Map(saved));
  });

  it("leaves the folder as it was, and never says it restored, when a file can't be written whole", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("notes.txt", "the whole text of the notes");
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    await harness.writeAsync("notes.txt", "changed");
    const now = await harness.snapshotAsync();
    const plan = await harness.planAsync(checkpoint);
    await ShortWrites.startAsync(t, u => u.toString() === "the whole text of the notes" ? 9 : u.toString() === " text of the notes" ? 0 : u.length);

    const result = await harness.restoreAsync(plan);

    assert.equal(result.outcome, RestoreOutcome.RolledBack);
    assert.deepEqual(await harness.snapshotAsync(), now);
    await RestoreFolder.of(harness).assertCleanAsync();
  });
});
