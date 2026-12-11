/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureRequest, type Checkpoint, PreviewRequest } from "@noldova/checkpoints.protocol";
import type { JsonObject } from "@noldova/context.json";

import type { CheckpointsHost } from "../../src/services/checkpoints-host.ts";
import { BothPreviews } from "./both-previews.fixture.ts";
import { CheckpointsContext } from "./checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { JsonFixture, type JsonFields } from "./json.fixture.ts";
import { ListingFixture } from "./listing.fixture.ts";
import { ServiceSeams } from "./service-seams.fixture.ts";
import { WatchFixture } from "./watch.fixture.ts";

// A folder whose service has a watch the test tells of each change, and a service with none, whose preview walks the whole
// folder, to hold the watched preview to.
export class WatchedPreview {
  private readonly walking: CheckpointsHost;

  public readonly harness: CheckpointsHarness;
  public readonly listed: readonly string[];
  public readonly service: CheckpointsHost;
  public readonly watch: WatchFixture;

  private constructor(harness: CheckpointsHarness, service: CheckpointsHost, walking: CheckpointsHost, watch: WatchFixture, listed: readonly string[]) {
    this.harness = harness;
    this.listed = listed;
    this.service = service;
    this.walking = walking;
    this.watch = watch;
  }

  public static async startAsync(t: TestContext): Promise<WatchedPreview> {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const watch = new WatchFixture();

    return new WatchedPreview(harness, await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open)), await harness.createServiceAsync(ServiceSeams.system), watch,
      ListingFixture.recordListings(t, harness.folder));
  }

  // The kept paths a capture writes for the checkpoint, with the folder's one repository, tool/.git.
  public static keptOf(checkpoint: string, ignoredPaths: readonly string[]): JsonObject {
    return { formatVersion: 1, checkpoint, ignoredPaths: [...ignoredPaths], repositoryPaths: ["tool/.git"] };
  }

  // What a preview keeps as it is, from its result.
  public static staysOf(preview: JsonObject): unknown {
    return JsonFixture.fieldOf(JsonFixture.fieldOf(preview, "plan"), "stays");
  }

  // A folder with files deep down that no change reaches, an ignored folder and a nested repository, captured whole.
  public async prepareAsync(): Promise<Checkpoint> {
    await this.harness.writeAsync(".gitignore", "build/\nlogs/\n");
    await this.harness.writeAsync("a.txt", "alpha");
    await this.harness.writeAsync("deep/x/y.txt", "y");
    await this.harness.writeAsync("build/out.bin", "out");
    await this.harness.writeAsync("vendor/lib/.git/HEAD", "ref: refs/heads/main\n");
    await this.harness.writeAsync("vendor/lib/z.ts", "z");

    return await this.captureAsync();
  }

  // Previews the checkpoint with the watch, then by a walk of the whole folder, and gives both and the folders the watched
  // preview listed.
  public async previewBothAsync(checkpoint: Checkpoint): Promise<BothPreviews> {
    const start = this.listed.length;
    const preview = await this.previewAsync(checkpoint);
    const listed = this.listed.slice(start);

    return new BothPreviews(preview, await this.walkAsync(checkpoint), listed);
  }

  public async captureAsync(paths: readonly string[] | null = null): Promise<Checkpoint> {
    const result = await this.service.captureAsync(new CaptureRequest(this.harness.reference, null, null, paths));
    assert.ok(!Object.isNull(result.checkpoint));

    return result.checkpoint;
  }

  // How each capture so far found the folder: by a "watched walk" or a "walk".
  public methods(): readonly string[] {
    return CheckpointsContext.messagesOf(this.harness.context.log).filter(t => t.startsWith("Capture of")).map(t => t.includes(" watched walk ") ? "watched walk" : "walk");
  }

  public async previewAsync(checkpoint: Checkpoint): Promise<JsonObject> {
    return (await this.service.previewRestoreAsync(new PreviewRequest(this.harness.reference, checkpoint.id, null))).toJson();
  }

  public async readKeptAsync(): Promise<JsonFields> {
    return await this.harness.readStoreFileAsync("kept.json");
  }

  public async walkAsync(checkpoint: Checkpoint): Promise<JsonObject> {
    return (await this.walking.previewRestoreAsync(new PreviewRequest(this.harness.reference, checkpoint.id, null))).toJson();
  }
}
