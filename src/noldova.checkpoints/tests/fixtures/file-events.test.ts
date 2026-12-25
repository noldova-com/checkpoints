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
  it("counts no try whose wait the test process held well past its end, and fails naming the stall rather than the machine's file events", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const stalled = 50;
    const stall = async (): Promise<void> => {
      const until = performance.now() + 50 + stalled + 20;
      while (performance.now() < until)
        await Promise.resolve();
    };

    await assert.rejects(FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"), stall, 50, 200, stalled),
      (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith("The test process stalled past the 50 ms the daemon waits for its cookie file in each of ")
        && error.message.endsWith("this is the test process's load, not the machine's file events or the module."));
  });

  it("fails naming the machine's file-event delay when no file's event arrives within the cookie wait", async t => {
    const harness = await CheckpointsHarness.startAsync(t);

    await assert.rejects(FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"), async () => await Promise.resolve(), 50, 100, Number.POSITIVE_INFINITY),
      (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith("This machine's file events, FSEvents on macOS, are too slow for Git's fsmonitor daemon: no 3 files in a row of ")
        && error.message.includes("within the 50 ms the daemon waits for its cookie file, and none of their events arrived.")
        && error.message.endsWith("this is the machine's file-event delay, not the module's."));
  });

  it("fails naming the likely file-event delay and the daemon's setup when the daemon wrote that it stopped waiting for its cookie, and passes any other output", () => {
    const written = "error: fsmonitor: cookie_result '-1' != SEEN\n";

    assert.throws(() => FileEventsFixture.requireCookieSeen(written), (error: unknown) => error instanceof assert.AssertionError
      && error.message === "Git's fsmonitor daemon stopped waiting for its cookie file's event and answered that anything may have changed. This machine's file events reached a watch within the daemon's 1000 ms wait shortly before, so the likely cause is a delay in them, FSEvents on macOS, that began since; if this machine's events stay on time, look at the daemon's setup, such as its Git folder and work tree. It wrote: error: fsmonitor: cookie_result '-1' != SEEN");
    assert.doesNotThrow(() => FileEventsFixture.requireCookieSeen(""));
    assert.doesNotThrow(() => FileEventsFixture.requireCookieSeen("warning: something else\n"));
  });
});
