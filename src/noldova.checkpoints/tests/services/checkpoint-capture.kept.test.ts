/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { WatchedPreview } from "../fixtures/watched-preview.fixture.ts";

describe("CheckpointCapture's kept paths", () => {
  it("keeps what a whole walk left as it was, carries it through a watched capture and one of given paths, and walks the whole folder again for another checkpoint's", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync(".gitignore", "build/\n");
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("build/o.bin", "o");
    await harness.writeAsync("tool/.git/HEAD", "ref: refs/heads/main\n");
    const keptAsync = async (): Promise<unknown> => await harness.readStoreFileAsync("kept.json");
    const kept = (id: string, ignoredPaths: readonly string[]): unknown => ({ formatVersion: 1, checkpoint: id, ignoredPaths, repositoryPaths: ["tool/.git"] });

    const whole = await watched.captureAsync();
    const wholeKept = await keptAsync();
    await harness.writeAsync("sub/build/x.bin", "x");
    watched.watch.change("sub", "sub/build", "sub/build/x.bin");
    const watchedOne = await watched.captureAsync();
    const watchedKept = await keptAsync();
    await rm(path.join(harness.folder, "build"), { recursive: true });
    const given = await watched.captureAsync(["build"]);
    const givenKept = await keptAsync();
    await writeFile(path.join(harness.store, "kept.json"), JSON.stringify(wholeKept));
    await harness.writeAsync("a.txt", "alpha 2");
    watched.watch.change("a.txt");
    const again = await watched.captureAsync();

    assert.deepEqual([wholeKept, watchedKept, givenKept, await keptAsync()],
      [kept(whole.id, ["build"]), kept(watchedOne.id, ["build", "sub/build"]), kept(given.id, ["sub/build"]), kept(again.id, ["sub/build"])]);
    assert.deepEqual(watched.methods(), ["walk", "watched walk", "walk", "walk"]);
  });
});
