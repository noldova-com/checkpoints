/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { describe, it } from "node:test";

import { CaptureRequest, FolderReference } from "@noldova/checkpoints.protocol";

import { FolderWalker } from "../../src/services/folder-walker.ts";
import { RestoreRunner } from "../../src/services/restore-runner.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

class CaptureLines {
  public static of(harness: CheckpointsHarness): readonly string[] {
    return CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("Capture of"));
  }
}

describe("CheckpointCapture's log", () => {

  it("writes a line for each capture naming each phase and its time, and the paths it walked and the files it read, never a path", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "a");
    await harness.writeAsync("b.txt", "bb");
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const walkAsync = FolderWalker.prototype.walkAsync;
    t.mock.method(FolderWalker.prototype, "walkAsync", async function (this: FolderWalker, ...walk: Parameters<FolderWalker["walkAsync"]>) {
      harness.clock.tick(5);
      return await walkAsync.apply(this, walk);
    });

    await harness.checkpointAsync("First");
    await harness.writeAsync("b.txt", "ccc");
    await harness.checkpointAsync("Second");

    assert.deepEqual(CaptureLines.of(harness), [
      "Capture of the folder project-1: Captured; wait 0 ms, recovery 0 ms, open 0 ms, index read 0 ms, count 0 ms, walk 5 ms, records 0 ms, read 0 ms, commit 0 ms, " +
        "index write 0 ms; paths walked 2, files read 2, bytes read 3.",
      "Capture of the folder project-1: Captured; wait 0 ms, recovery 0 ms, open 0 ms, index read 0 ms, count 0 ms, walk 5 ms, records 0 ms, read 0 ms, commit 0 ms, " +
        "index write 0 ms; paths walked 2, files read 1, bytes read 3."
    ]);
  });

  it("writes the line of a capture that found no folder, failed or was stopped, with the phases it ended", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "a");
    const controller = new AbortController();
    const walking = t.mock.method(FolderWalker.prototype, "walkAsync", async () => {
      throw new Error("The walk broke.");
    });

    await assert.rejects(harness.captureAsync(null), /The walk broke\./);
    walking.mock.mockImplementation(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    await assert.rejects(harness.service.captureAsync(new CaptureRequest(new FolderReference(CheckpointsHarness.identity, harness.folder), null, null, null), controller.signal));
    await rm(harness.folder, { recursive: true });
    await harness.captureAsync(null);

    assert.deepEqual(CaptureLines.of(harness), [
      "Capture of the folder project-1: failed (Error); wait 0 ms, recovery 0 ms, open 0 ms, index read 0 ms, count 0 ms.",
      "Capture of the folder project-1: stopped; wait 0 ms, recovery 0 ms, open 0 ms, index read 0 ms, count 0 ms.",
      "Capture of the folder project-1: FolderMissing; wait 0 ms, recovery 0 ms."
    ]);
  });

  it("writes the line of a capture stopped while it waits behind the folder's earlier capture, and of one whose check for an interrupted restore fails", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "a");
    const { promise: walking, resolve: walked } = Promise.withResolvers<void>();
    const { promise: released, resolve: release } = Promise.withResolvers<void>();
    const walkAsync = FolderWalker.prototype.walkAsync;
    t.mock.method(FolderWalker.prototype, "walkAsync", async function (this: FolderWalker, ...walk: Parameters<FolderWalker["walkAsync"]>) {
      walked();
      await released;
      return await walkAsync.apply(this, walk);
    });
    const first = harness.captureAsync("First");
    await walking;
    const controller = new AbortController();
    const waiting = harness.service.captureAsync(new CaptureRequest(new FolderReference(CheckpointsHarness.identity, harness.folder), null, null, null), controller.signal);

    controller.abort();
    await assert.rejects(waiting);
    release();
    await first;
    t.mock.method(RestoreRunner.prototype, "recoverAsync", async () => {
      throw new Error("The journal broke.");
    });
    await assert.rejects(harness.captureAsync(null), /The journal broke\./);

    assert.deepEqual(CaptureLines.of(harness), [
      "Capture of the folder project-1: stopped.",
      "Capture of the folder project-1: Captured; wait 0 ms, recovery 0 ms, open 0 ms, index read 0 ms, count 0 ms, walk 0 ms, records 0 ms, read 0 ms, commit 0 ms, " +
        "index write 0 ms; paths walked 1, files read 1, bytes read 1.",
      "Capture of the folder project-1: failed (Error); wait 0 ms."
    ]);
  });
});
