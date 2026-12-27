/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureRequest, PreviewRequest, RestoreOutcome, RestoreRequest } from "@noldova/checkpoints.protocol";

import { Clock } from "../../src/services/clock.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FileEventsFixture } from "../fixtures/file-events.fixture.ts";
import { ListingMoment } from "../fixtures/listing-moment.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchedPreview } from "../fixtures/watched-preview.fixture.ts";

describe("RestorePlanner's preview with the folder's watch", () => {
  it("previews the whole folder from what the watch saw change, walking only that, as a walk of the whole folder does", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    await watched.harness.writeAsync("a.txt", "alpha 2");
    await watched.harness.writeAsync("c.txt", "new");
    watched.watch.change("a.txt", "c.txt");

    const both = await watched.previewBothAsync(first);

    assert.deepEqual(both.watched, both.walked);
    assert.deepEqual(WatchedPreview.staysOf(both.watched), [{ path: "build", reason: "Ignored" }, { path: "vendor", reason: "RepositoryFolder" },
      { path: "vendor/lib", reason: "RepositoryFolder" }, { path: "vendor/lib/.git", reason: "Repository" }]);
    assert.ok(!both.listed.includes("deep") && !both.listed.includes("deep/x") && !both.listed.includes("vendor/lib"));
  });

  it("plans nothing for the unchanged files beside a changed or new one, and leaves them as they are when it restores, whole or by path", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const { harness, service } = watched;
    const unchanged = ["deep/beside.txt", "deep/x/beside.txt", "deep/x/y.txt"];
    for (const name of unchanged)
      await harness.writeAsync(name, name);
    const changed = path.join(harness.folder, "deep/x/z/changed.txt");
    await harness.writeAsync("deep/x/z/changed.txt", "before");
    const first = await watched.captureAsync();
    const statsAsync = async (): Promise<readonly string[]> => await Promise.all(unchanged.map(async u => {
      const stats = await lstat(path.join(harness.folder, u), { bigint: true });
      return `${stats.ino} ${stats.mtimeNs} ${stats.ctimeNs}`;
    }));
    const before = await statsAsync();

    for (const paths of [null, ["deep/x/new/n.txt", "deep/x/z/changed.txt"], ["deep/x/new/n.txt"]]) {
      await writeFile(changed, "after");
      await harness.writeAsync("deep/x/new/n.txt", "new");
      watched.watch.change("deep/x/new/n.txt", "deep/x/z/changed.txt");
      const preview = await service.previewRestoreAsync(new PreviewRequest(harness.reference, first.id, paths));
      assert.ok(!Object.isNull(preview.plan));
      assert.deepEqual(preview.plan.steps.map(u => u.path), paths ?? ["deep/x/new/n.txt", "deep/x/z/changed.txt"]);

      const restored = await service.restoreAsync(new RestoreRequest(harness.reference, preview.plan));

      assert.equal(restored.outcome, RestoreOutcome.Restored);
      assert.equal(await readFile(changed, "utf8"), paths?.length === 1 ? "after" : "before");
      assert.deepEqual((await readdir(path.join(harness.folder, "deep/x"))).sort(), ["beside.txt", "y.txt", "z"]);
      assert.deepEqual(await statsAsync(), before);
    }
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

    const ignored = await watched.previewBothAsync(first);
    await harness.writeAsync("tool/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("tool/t.ts", "t");
    await rm(path.join(harness.folder, "vendor"), { recursive: true });
    watched.watch.change("tool", "tool/t.ts", "vendor", "vendor/lib", "vendor/lib/z.ts");
    const repositories = await watched.previewBothAsync(first);

    assert.deepEqual(ignored.watched, ignored.walked);
    assert.deepEqual(WatchedPreview.staysOf(ignored.watched), [{ path: "large.bin", reason: "TooLarge" }, { path: "logs", reason: "Ignored" }, { path: "vendor", reason: "RepositoryFolder" },
      { path: "vendor/lib", reason: "RepositoryFolder" }, { path: "vendor/lib/.git", reason: "Repository" }]);
    assert.ok(!ignored.listed.includes("deep"));
    assert.deepEqual(repositories.watched, repositories.walked);
    assert.deepEqual(WatchedPreview.staysOf(repositories.watched), [{ path: "large.bin", reason: "TooLarge" }, { path: "logs", reason: "Ignored" }, { path: "tool", reason: "RepositoryFolder" },
      { path: "tool/.git", reason: "Repository" }]);
  });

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

  it("walks the whole folder, as a preview with no watch does, before the service has a watch", async t => {
    const watched = await WatchedPreview.startAsync(t);
    await watched.harness.writeAsync("deep/x/y.txt", "y");
    const notYet = await watched.harness.checkpointAsync(null);

    const both = await watched.previewBothAsync(notYet);

    assert.deepEqual(both.watched, both.walked);
    assert.ok(both.listed.includes("deep/x"));
  });

  it("walks the whole folder, as a preview with no watch does, whenever the watch can't vouch for what it kept", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha 2");
    watched.watch.change("a.txt");
    watched.watch.missChanges();
    const missed = await watched.previewBothAsync(first);
    await watched.captureAsync();
    const older = await readFile(path.join(harness.store, "kept.json"));
    await harness.writeAsync("c.txt", "new");
    watched.watch.change("c.txt");
    await watched.captureAsync();
    await writeFile(path.join(harness.store, "kept.json"), older);
    const stale = await watched.previewBothAsync(first);
    harness.context.settings.write("checkpoints.followIgnoreFiles", false);
    await watched.captureAsync();
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await mkdir(path.join(harness.folder, "empty"));
    watched.watch.change("empty");
    const mode = await watched.previewBothAsync(first);

    assert.deepEqual([missed.watched, stale.watched, mode.watched], [missed.walked, stale.walked, mode.walked]);
    assert.deepEqual([missed, stale, mode].map(u => u.listed.includes("deep/x")), [true, true, true]);
  });

  it("answers FolderMissing, as a walk of the whole folder does, when the folder goes while the watch's paths are walked", async t => {
    const watched = await WatchedPreview.startAsync(t);
    const first = await watched.prepareAsync();
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha 2");
    watched.watch.change("a.txt");
    ListingFixture.beforeListing(t, new ListingMoment(() => harness.folder, async () => await rename(harness.folder, `${harness.folder}-moved`)));

    const preview = await watched.previewAsync(first);

    assert.equal(preview["outcome"], "FolderMissing");
  });
});
