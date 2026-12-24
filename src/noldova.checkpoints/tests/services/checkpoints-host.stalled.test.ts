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

import type { Checkpoint } from "@noldova/checkpoints.protocol";

import { FolderWalkStalledException } from "../../src/api/index.ts";
import { Resources } from "../../src/resources.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldCallFixture } from "../fixtures/held-call.fixture.ts";

describe("CheckpointsHost's requests for a folder that stops answering", () => {
  const changedAsync = async (harness: CheckpointsHarness): Promise<Checkpoint> => {
    await harness.writeAsync("a.txt", "a");
    const checkpoint = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "a 2");
    return checkpoint;
  };

  it("ends a capture, compare, preview or read when the folder never answers, or a file it reads or describes, and runs the next request", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const checkpoint = await changedAsync(harness);
    const file = path.join(harness.folder, "a.txt");
    const endsAsync = async (call: HeldCallFixture, requestAsync: () => Promise<unknown>): Promise<void> => {
      const running = requestAsync();
      await Promise.race([call.held, running]);
      harness.clock.tick(Resources.walkIdleMilliseconds);
      await assert.rejects(running, new FolderWalkStalledException(harness.folder, Resources.walkIdleMilliseconds));
      call.letGo();
      assert.deepEqual((await harness.listAsync()).map(u => u.id), [checkpoint.id]);
    };
    const compareAsync = (): Promise<unknown> => harness.compareAsync(checkpoint, null);
    const previewAsync = (): Promise<unknown> => harness.previewAsync(checkpoint);
    const readAsync = (): Promise<unknown> => harness.readAsync(checkpoint, "a.txt", "now");

    for (const requestAsync of [() => harness.captureAsync(null), compareAsync, previewAsync, readAsync])
      await endsAsync(HeldCallFixture.stat(t, harness.folder), requestAsync);
    for (const requestAsync of [compareAsync, previewAsync, readAsync])
      await endsAsync(HeldCallFixture.open(t, file), requestAsync);
    // The first open reads the file's content for its object id, the second its head for whether it's text.
    for (const requestAsync of [compareAsync, previewAsync])
      await endsAsync(HeldCallFixture.open(t, file, 1), requestAsync);
  });
});
