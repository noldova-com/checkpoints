/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

import { CaptureRequest, CompareRequest } from "@noldova/checkpoints.protocol";

import { Clock } from "../../src/services/clock.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

describe("ProbeWatchTimes", () => {
  for (const isRepository of [false, true]) {
    it(`probes a teamrun-like turn's capture and compare, in a repository ${String(isRepository)}`, async t => {
      const lines: string[] = [];
      const since = (started: number): string => `${Math.round(performance.now() - started)} ms`;
      const harness = await CheckpointsHarness.startAsync(t);
      await harness.writeAsync("a.txt", "start");
      if (isRepository)
        execFileSync("git", ["init", "-q", harness.folder]);
      const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(WatchOpeners.forPlatform(process.platform, Clock.system)));
      for (let turn = 0; turn < 12; turn++) {
        const started = performance.now();
        const captured = await service.captureAsync(new CaptureRequest(harness.reference, null, null, null));
        lines.push(`PROBE capture ${String(turn)} ${since(started)}`);
        process.stderr.write(`PROBE capture ${String(turn)} ${since(started)}` + String.fromCharCode(10));
        await harness.writeAsync("a.txt", `turn ${String(turn)}`);
        if (isRepository)
          execFileSync("git", ["-C", harness.folder, "status", "--porcelain"]);
        const checkpoint = captured.checkpoint?.id ?? "";
        const compared = performance.now();
        await service.compareAsync(new CompareRequest(harness.reference, checkpoint, null));
        process.stderr.write(`PROBE compare ${String(turn)} ${since(compared)}` + String.fromCharCode(10));
      }
      await service.stopAsync();
      assert.fail("PROBE keep the log");
    });
  }
});
