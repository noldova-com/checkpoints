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

  it("fails naming the machine's file-event delay when the daemon wrote that it stopped waiting for its cookie, and passes any other output", () => {
    const written = "error: fsmonitor: cookie_result '-1' != SEEN\n";

    assert.throws(() => FileEventsFixture.requireCookieSeen(written), (error: unknown) => error instanceof assert.AssertionError
      && error.message === "Git's fsmonitor daemon stopped waiting for its cookie file's event, as this machine's file events, FSEvents on macOS, came later than the 1000 ms it waits, so it answered that anything may have changed; this is the machine's file-event delay, not the module's. It wrote: error: fsmonitor: cookie_result '-1' != SEEN");
    assert.doesNotThrow(() => FileEventsFixture.requireCookieSeen(""));
    assert.doesNotThrow(() => FileEventsFixture.requireCookieSeen("warning: something else\n"));
  });
});
