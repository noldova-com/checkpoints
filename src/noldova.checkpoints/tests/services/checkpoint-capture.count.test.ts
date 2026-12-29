/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { linkSync, truncateSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, CaptureRequest, CaptureResult } from "@noldova/checkpoints.protocol";

import { FolderWalker } from "../../src/services/folder-walker.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchFixture } from "../fixtures/watch.fixture.ts";

const limit = 1024 * 1024 * 1024;
const partSize = 10 * 1024 * 1024;
const partCount = 140;
const partsPerFile = 20;

// Files whose sizes come to 1,400 MiB, 20 names for each file, as an empty file takes its whole size on Windows' disk.
const writeLargeAsync = async (harness: CheckpointsHarness): Promise<void> => {
  for (let first = 0; first < partCount; first += partsPerFile) {
    const file = await harness.writeAsync(`moved/zz/part-${first}.bin`, "");
    truncateSync(file, partSize);
    for (let part = first + 1; part < first + partsPerFile; part++)
      linkSync(file, path.join(harness.folder, "moved", "zz", `part-${part}.bin`));
  }
};
const isRefusedEarly = (result: CaptureResult): boolean =>
  result.outcome === CaptureOutcome.TooLarge && result.contentLimit === limit && (result.contentSize ?? 0) > limit && (result.contentSize ?? 0) <= limit + 17 * partSize;

describe("A capture that would add over 1 GiB", () => {
  it("is refused with the size counted so far, before it walks the folder, the first time and each time after", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await writeLargeAsync(harness);
    for (let file = 0; file < 50; file++)
      await harness.writeAsync(`moved/clone/src/lib/file-${file}.ts`, "x");
    const walking = t.mock.method(FolderWalker.prototype, "walkAsync");

    const results = [await harness.captureAsync(null), await harness.captureAsync(null)];

    assert.deepEqual(results.map(isRefusedEarly), [true, true], JSON.stringify(results));
    assert.equal(walking.mock.callCount(), 0);
  });

  it("is refused after the walk when the files grew to over 1 GiB once they were counted", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const walkAsync = FolderWalker.prototype.walkAsync;
    t.mock.method(FolderWalker.prototype, "walkAsync", async function (this: FolderWalker, ...walk: Parameters<FolderWalker["walkAsync"]>) {
      await writeLargeAsync(harness);
      return await walkAsync.apply(this, walk);
    });

    const result = await harness.captureAsync(null);

    assert.deepEqual([result.outcome, result.contentSize, result.contentLimit], [CaptureOutcome.TooLarge, partCount * partSize + "alpha".length, limit]);
  });

  it("is refused before it walks the paths its watch saw change, and taken once they are small", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const watch = new WatchFixture();
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open));
    const request = new CaptureRequest(harness.reference, null, null, null);
    await harness.writeAsync("a.txt", "alpha");
    const first = await service.captureAsync(request);
    await writeLargeAsync(harness);
    watch.change("moved");
    const walking = t.mock.method(FolderWalker.prototype, "walkAsync");

    const refused = await service.captureAsync(request);
    const walksOfRefused = walking.mock.callCount();
    for (let part = 0; part < partCount; part++)
      truncateSync(await harness.writeAsync(`moved/zz/part-${part}.bin`, ""), 1);
    const taken = await service.captureAsync(request);

    assert.equal(first.outcome, CaptureOutcome.Captured);
    assert.equal(isRefusedEarly(refused), true, JSON.stringify(refused));
    assert.equal(walksOfRefused, 0);
    assert.equal(taken.outcome, CaptureOutcome.Captured);
  });
});
