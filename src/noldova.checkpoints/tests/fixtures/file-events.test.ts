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

import { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { FileEventsFixture } from "./file-events.fixture.ts";

describe("FileEventsFixture", () => {
  it("fails naming the machine's file-event delay when no file's event arrives within the cookie wait", async t => {
    const harness = await CheckpointsHarness.startAsync(t);

    await assert.rejects(FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"), async () => await Promise.resolve(), 50, 200),
      (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith("This machine's file events, FSEvents on macOS, are too slow for Git's fsmonitor daemon: no 3 files in a row of ")
        && error.message.includes("within the 50 ms the daemon waits for its cookie file, and none of their events arrived.")
        && error.message.endsWith("this is the machine's file-event delay, not the module's."));
  });
});
