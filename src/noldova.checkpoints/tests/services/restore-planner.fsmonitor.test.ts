/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureRequest, PreviewRequest } from "@noldova/checkpoints.protocol";

import { Clock } from "../../src/services/clock.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FileEventsFixture } from "../fixtures/file-events.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchedPreview } from "../fixtures/watched-preview.fixture.ts";

// Git's fsmonitor daemon runs in a file of its own, so nothing it leaves running on Windows slows the watched preview's
// other specs.
describe("RestorePlanner's preview through Git's fsmonitor daemon", () => {
  // On Windows the daemon names the files a capture read, so a second capture takes those in and becomes the watch's base.
  it("keeps no ignored folder removed after the watch's base, as Git's fsmonitor daemon tells of it, as a walk of the whole folder does", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"));
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(WatchOpeners.forPlatform(process.platform, Clock.system)));
    const listed = ListingFixture.recordListings(t, harness.folder);
    await harness.writeAsync(".gitignore", "build/\n");
    await harness.writeAsync("deep/x/y.txt", "y");
    await harness.writeAsync("build/sub/out.bin", "out");
    const first = (await service.captureAsync(new CaptureRequest(harness.reference, null, null, null))).checkpoint;
    assert.ok(!Object.isNull(first));
    await service.captureAsync(new CaptureRequest(harness.reference, null, null, null));
    const daemon = harness.context.started.find(u => u.command === "fsmonitor--daemon");
    await rm(path.join(harness.folder, "build"), { recursive: true });
    const start = listed.length;

    const preview = (await service.previewRestoreAsync(new PreviewRequest(harness.reference, first.id, null))).toJson();
    const listedByPreview = listed.slice(start);
    const walked = (await (await harness.createServiceAsync(ServiceSeams.system)).previewRestoreAsync(new PreviewRequest(harness.reference, first.id, null))).toJson();
    await service.stopAsync();
    await daemon?.owned.exited;

    FileEventsFixture.requireCookieSeen(daemon?.written.join("") ?? "");
    assert.deepEqual(preview, walked);
    assert.deepEqual(WatchedPreview.staysOf(preview), []);
    assert.ok(!listedByPreview.includes("deep/x"));
  });
});
