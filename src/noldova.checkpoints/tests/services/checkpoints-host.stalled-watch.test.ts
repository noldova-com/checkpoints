/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CaptureRequest, ListRequest } from "@noldova/checkpoints.protocol";

import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HeldCallFixture } from "../fixtures/held-call.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

describe("CheckpointsHost's capture cancelled while its watch waits for the folder", () => {
  it("ends at once when its caller cancels it before the folder's file system answered, starts no daemon, and runs the next request", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "a");
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(WatchOpeners.forPlatform(process.platform, new ManualClock())));
    const cancel = new AbortController();
    const reason = new Error("cancelled by its caller");
    const call = HeldCallFixture.statfs(t, harness.folder);

    const capturing = service.captureAsync(new CaptureRequest(harness.reference, null, null, null), cancel.signal);
    await Promise.race([call.held, capturing]);
    const start = harness.context.requests.length;
    cancel.abort(reason);

    await assert.rejects(capturing, reason);
    assert.deepEqual((await service.listAsync(new ListRequest(harness.reference))).checkpoints, []);
    assert.equal(harness.commandsSince(start).includes("fsmonitor--daemon"), false);
  });
});
