/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { ListingFixture } from "../fixtures/listing.fixture.ts";
import { WatchedPreview } from "../fixtures/watched-preview.fixture.ts";

describe("RestorePlanner's preview with the folder's watch", () => {
  it("previews the whole folder from what the watch saw change, walking only that, as a walk of the whole folder does", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    await watched.harness.writeAsync("a.txt", "alpha 2");
    await watched.harness.writeAsync("c.txt", "new");
    watched.watch.change("a.txt", "c.txt");

    const [preview, walked, listedByPreview] = await watched.previewBothAsync(first);

    assert.deepEqual(preview, walked);
    assert.deepEqual(WatchedPreview.staysOf(preview), [{ path: "build", reason: "Ignored" }, { path: "vendor", reason: "RepositoryFolder" },
      { path: "vendor/lib", reason: "RepositoryFolder" }, { path: "vendor/lib/.git", reason: "Repository" }]);
    assert.ok(!listedByPreview.includes("deep") && !listedByPreview.includes("deep/x") && !listedByPreview.includes("vendor/lib"));
  });

  it("keeps an ignored folder or a repository made or removed away from the earlier changes as a walk of the whole folder does", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha 2");
    await mkdir(path.join(harness.folder, "made-empty"));
    await harness.writeAsync("large.bin", Buffer.alloc(10 * 1024 * 1024 + 1));
    watched.watch.change("a.txt", "made-empty", "large.bin");
    await watched.captureAsync();
    await harness.writeAsync("logs/l.txt", "log");
    await rm(path.join(harness.folder, "build"), { recursive: true });
    watched.watch.change("logs", "logs/l.txt", "build", "build/out.bin");

    const [ignored, ignoredWalked, ignoredListed] = await watched.previewBothAsync(first);
    await harness.writeAsync("tool/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("tool/t.ts", "t");
    await rm(path.join(harness.folder, "vendor"), { recursive: true });
    watched.watch.change("tool", "tool/t.ts", "vendor", "vendor/lib", "vendor/lib/z.ts");
    const [repositories, repositoriesWalked] = await watched.previewBothAsync(first);

    assert.deepEqual(ignored, ignoredWalked);
    assert.deepEqual(WatchedPreview.staysOf(ignored), [{ path: "large.bin", reason: "TooLarge" }, { path: "logs", reason: "Ignored" }, { path: "vendor", reason: "RepositoryFolder" },
      { path: "vendor/lib", reason: "RepositoryFolder" }, { path: "vendor/lib/.git", reason: "Repository" }]);
    assert.ok(!ignoredListed.includes("deep"));
    assert.deepEqual(repositories, repositoriesWalked);
    assert.deepEqual(WatchedPreview.staysOf(repositories), [{ path: "large.bin", reason: "TooLarge" }, { path: "logs", reason: "Ignored" }, { path: "tool", reason: "RepositoryFolder" },
      { path: "tool/.git", reason: "Repository" }]);
  });

  it("walks the whole folder, as a preview with no watch does, before the service has a watch", async t => {
    const watched = await WatchedPreview.startAsync(t);
    await watched.harness.writeAsync("deep/x/y.txt", "y");
    const notYet = await watched.harness.checkpointAsync(null);

    const [preview, walked, listed] = await watched.previewBothAsync(notYet);

    assert.deepEqual(preview, walked);
    assert.ok(listed.includes("deep/x"));
  });

  it("walks the whole folder, as a preview with no watch does, whenever the watch can't vouch for what it kept", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha 2");
    watched.watch.change("a.txt");
    watched.watch.missChanges();
    const [missed, missedWalked, missedListed] = await watched.previewBothAsync(first);
    await watched.captureAsync();
    const older = await readFile(path.join(harness.store, "kept.json"));
    await harness.writeAsync("c.txt", "new");
    watched.watch.change("c.txt");
    await watched.captureAsync();
    await writeFile(path.join(harness.store, "kept.json"), older);
    const [stale, staleWalked, staleListed] = await watched.previewBothAsync(first);
    harness.context.settings.write("checkpoints.followIgnoreFiles", false);
    await watched.captureAsync();
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await mkdir(path.join(harness.folder, "empty"));
    watched.watch.change("empty");
    const [mode, modeWalked, modeListed] = await watched.previewBothAsync(first);

    assert.deepEqual([missed, stale, mode], [missedWalked, staleWalked, modeWalked]);
    assert.deepEqual([missedListed, staleListed, modeListed].map(u => u.includes("deep/x")), [true, true, true]);
  });

  it("answers FolderMissing, as a walk of the whole folder does, when the folder goes while the watch's paths are walked", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha 2");
    watched.watch.change("a.txt");
    ListingFixture.beforeListing(t, [() => harness.folder, async () => await rename(harness.folder, `${harness.folder}-moved`)]);

    const preview = await watched.previewAsync(first);

    assert.equal(preview["outcome"], "FolderMissing");
  });
});
