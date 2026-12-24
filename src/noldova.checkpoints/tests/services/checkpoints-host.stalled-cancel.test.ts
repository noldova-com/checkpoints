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

import { PreviewRequest, type Checkpoint } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldCallFixture } from "../fixtures/held-call.fixture.ts";

describe("CheckpointsHost's requests cancelled while a file never answers", () => {
  const changedAsync = async (harness: CheckpointsHarness): Promise<Checkpoint> => {
    await harness.writeAsync("a.txt", "a");
    const checkpoint = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "a 2");
    return checkpoint;
  };

  it("ends a preview at once when its caller cancels it, runs the next request, and ends a compare at once as the module stops", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const checkpoint = await changedAsync(harness);
    const cancel = new AbortController();
    const reason = new Error("cancelled by its caller");
    const file = path.join(harness.folder, "a.txt");

    const previewed = HeldCallFixture.open(t, file);
    const previewing = harness.service.previewRestoreAsync(new PreviewRequest(harness.reference, checkpoint.id, null), cancel.signal);
    await Promise.race([previewed.held, previewing]);
    cancel.abort(reason);
    await assert.rejects(previewing, reason);
    previewed.letGo();
    assert.deepEqual((await harness.listAsync()).map(u => u.id), [checkpoint.id]);

    const compared = HeldCallFixture.open(t, file);
    const comparing = assert.rejects(harness.compareAsync(checkpoint, null), { name: "AbortError" });
    await compared.held;
    await harness.service.stopAsync();
    await comparing;
  });
});
