/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import { FolderWalkStalledException } from "../../src/api/index.ts";
import { Resources } from "../../src/resources.ts";
import { FolderLimit } from "../../src/services/folder-limit.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";
import { WalkedFolder } from "../fixtures/walked-folder.fixture.ts";

describe("FolderLimit", { concurrency: true }, () => {
  const uncancelled: AbortSignal = new AbortController().signal;

  it("gives the work's result or failure, and leaves no limit running", async () => {
    const clock = new ManualClock();
    const limit = new FolderLimit(clock);
    const failure = new Error("the work failed");

    assert.equal(await limit.runAsync("/work/project", uncancelled, async () => await Promise.resolve(7)), 7);
    await assert.rejects(limit.runAsync("/work/project", uncancelled, async () => await Promise.reject(failure)), failure);

    assert.deepEqual(clock.pending, []);
  });

  it("fails with the folder and the limit once the whole limit has passed since the last answer", async () => {
    const clock = new ManualClock();
    const running = new FolderLimit(clock).runAsync("/work/project", uncancelled, async deadline => {
      clock.tick(Resources.walkIdleMilliseconds - 1);
      deadline.restart();
      clock.tick(Resources.walkIdleMilliseconds - 1);
      await new Promise<never>(() => undefined);
    });
    const pending = clock.pending;
    clock.tick(1);

    await assert.rejects(running, new FolderWalkStalledException("/work/project", Resources.walkIdleMilliseconds));
    assert.deepEqual([pending, clock.pending], [[1], []]);
  });

  it("fails with the signal's reason when it aborts while the work waits, and doesn't start work whose signal has aborted", async () => {
    const clock = new ManualClock();
    const limit = new FolderLimit(clock);
    const cancel = new AbortController();
    const reason = new Error("cancelled by its caller");
    let starts = 0;
    const heldAsync = async (): Promise<never> => {
      starts += 1;
      return await new Promise<never>(() => undefined);
    };

    const running = limit.runAsync("/work/project", cancel.signal, heldAsync);
    cancel.abort(reason);

    await assert.rejects(running, reason);
    await assert.rejects(limit.runAsync("/work/project", cancel.signal, heldAsync), reason);
    assert.equal(starts, 1);
    assert.deepEqual(clock.pending, []);
  });

  it("tells a folder from a file and from nothing", async t => {
    const folder = await WalkedFolder.createAsync(t, "a.txt");
    const limit = new FolderLimit(new ManualClock());

    assert.deepEqual(await Promise.all([folder, path.join(folder, "a.txt"), path.join(folder, "gone")].map(u => limit.isFolderAsync(u, uncancelled))), [true, false, false]);
  });
});
