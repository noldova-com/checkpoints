/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import {
  CaptureOutcome, CaptureRequest, CompareOutcome, CompareRequest, FolderReference, PreviewOutcome, PreviewRequest, RestoreOutcome
} from "@noldova/checkpoints.protocol";

import { HomeFolder } from "../../src/models/home-folder.ts";
import type { WatchOpener } from "../../src/models/watch-opener.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchFixture } from "../fixtures/watch.fixture.ts";

// A watch that keeps the folders it was asked to watch.
class OpenedWatch {
  public readonly folders: string[] = [];
  private readonly watch: WatchFixture = new WatchFixture();

  public readonly open: WatchOpener = async (git, store, folder, note, lose, signal) => {
    this.folders.push(folder);
    return await this.watch.open(git, store, folder, note, lose, signal);
  };
}

describe("CheckpointsHost with the home folder", { concurrency: true }, () => {
  it("refuses to capture the home folder, a folder above it or the file system's root, walking nothing and starting no watch", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const watch = new OpenedWatch();
    const seams = ServiceSeams.system.withWatch(watch.open);
    const atHome = await harness.createServiceAsync(seams.withHome(new HomeFolder(harness.folder)));
    const belowHome = await harness.createServiceAsync(seams.withHome(new HomeFolder(path.join(harness.folder, "me"))));
    const root = new FolderReference(CheckpointsHarness.identity, path.parse(harness.folder).root);

    const results = [
      await atHome.captureAsync(new CaptureRequest(harness.reference, null, null, null)),
      await belowHome.captureAsync(new CaptureRequest(harness.reference, null, null, null)),
      await atHome.captureAsync(new CaptureRequest(root, null, null, null))
    ];

    assert.deepEqual(results.map(t => [t.outcome, t.checkpoint]),
      [[CaptureOutcome.HomeFolder, null], [CaptureOutcome.HomeFolder, null], [CaptureOutcome.HomeFolder, null]]);
    assert.deepEqual([watch.folders, existsSync(harness.store), CheckpointsContext.messagesOf(harness.context.log).filter(t => t.startsWith("Capture of"))],
      [[], false, []]);
  });

  it("refuses to compare, preview or restore the home folder from a store that holds its checkpoint, walking and watching nothing", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const checkpoint = await harness.checkpointAsync("Before");
    await harness.writeAsync("a.txt", "changed");
    const plan = await harness.planAsync(checkpoint);
    const watch = new OpenedWatch();
    const atHome = await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open).withHome(new HomeFolder(harness.folder)));

    const compared = await atHome.compareAsync(new CompareRequest(harness.reference, checkpoint.id, null));
    const previewed = await atHome.previewRestoreAsync(new PreviewRequest(harness.reference, checkpoint.id, null));
    const restored = await harness.restoreAsync(plan, atHome);

    assert.deepEqual([compared.outcome, compared.changes, previewed.outcome, previewed.plan],
      [CompareOutcome.HomeFolder, [], PreviewOutcome.HomeFolder, null]);
    assert.deepEqual([restored.outcome, restored.before], [RestoreOutcome.HomeFolder, null]);
    assert.deepEqual([watch.folders, await harness.fileTextAsync("a.txt"), (await harness.listAsync()).map(t => t.id)], [[], "changed", [checkpoint.id]]);
  });

  it("captures and watches a folder inside the home folder", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const watch = new OpenedWatch();
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open).withHome(new HomeFolder(harness.root)));

    const result = await service.captureAsync(new CaptureRequest(harness.reference, null, null, null));

    assert.deepEqual([result.outcome, watch.folders], [CaptureOutcome.Captured, [harness.folder]]);
  });
});
