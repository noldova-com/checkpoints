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

import { CaptureRequest } from "@noldova/checkpoints.protocol";

import type { WatchOpener } from "../../src/models/watch-opener.ts";
import { Clock } from "../../src/services/clock.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

describe("ProbeWatchTimes", () => {
  it("probes the watch's start, query and capture times", async t => {
    const lines: string[] = [];
    const since = (started: number): string => `${Math.round(performance.now() - started)} ms`;
    const opener = WatchOpeners.forPlatform(process.platform, Clock.system);
    const timed: WatchOpener = async (git, store, folder, note, lose) => {
      const started = performance.now();
      const handle = await opener(git, store, folder, u => {
        if (u === null)
          lines.push("PROBE trivial");
        note(u);
      }, () => {
        lines.push("PROBE lost");
        lose();
      });
      lines.push(`PROBE start ${since(started)} ${String(handle !== null)}`);
      if (handle === null)
        return null;
      return {
        close: () => handle.close(),
        flushAsync: async () => {
          const asked = performance.now();
          await handle.flushAsync();
          lines.push(`PROBE query ${since(asked)}`);
        }
      };
    };
    const harness = await CheckpointsHarness.startAsync(t);
    for (let i = 0; i < 2000; i++)
      await harness.writeAsync(path.join(`d${String(i % 40)}`, `f${String(i)}.txt`), `file ${String(i)}`);
    const watched = await harness.createServiceAsync(ServiceSeams.system.withWatch(timed));
    for (let turn = 0; turn < 12; turn++) {
      await harness.writeAsync("a.txt", `turn ${String(turn)}`);
      const started = performance.now();
      await watched.captureAsync(new CaptureRequest(harness.reference, null, null, null));
      lines.push(`PROBE watched capture ${String(turn)} ${since(started)}`);
    }
    await watched.stopAsync();
    const walking = await harness.createServiceAsync(ServiceSeams.system);
    for (let turn = 0; turn < 4; turn++) {
      await harness.writeAsync("a.txt", `walk ${String(turn)}`);
      const started = performance.now();
      await walking.captureAsync(new CaptureRequest(harness.reference, null, null, null));
      lines.push(`PROBE walking capture ${String(turn)} ${since(started)}`);
    }
    await walking.stopAsync();
    const logged = CheckpointsContext.messagesOf(harness.context.log).filter(u => u.includes("walk"));
    process.stderr.write(`${[...lines, ...logged.map(u => `PROBE log ${u}`)].join("\n")}\n`);
    assert.fail("PROBE keep the log");
  });
});
