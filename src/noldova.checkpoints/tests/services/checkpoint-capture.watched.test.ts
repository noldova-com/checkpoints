/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, rename, rm, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, CaptureRequest, type Checkpoint } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import type { CheckpointsHost } from "../../src/services/checkpoints-host.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ListingMoment } from "../fixtures/listing-moment.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchFixture } from "../fixtures/watch.fixture.ts";

class WatchedCapture {
  public readonly harness: CheckpointsHarness;
  public readonly service: CheckpointsHost;
  public readonly watch: WatchFixture;

  private constructor(harness: CheckpointsHarness, service: CheckpointsHost, watch: WatchFixture) {
    this.harness = harness;
    this.service = service;
    this.watch = watch;
  }

  public static async startAsync(t: TestContext): Promise<WatchedCapture> {
    const harness = await CheckpointsHarness.startAsync(t);
    const watch = new WatchFixture();
    return new WatchedCapture(harness, await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open)), watch);
  }

  // A watched service whose restores find what another program wrote to a.txt after it was moved aside, so each restore ends
  // with a recovered checkpoint newer than the one the folder's index names.
  public static async startRecoveringAsync(t: TestContext): Promise<WatchedCapture> {
    const harness = await CheckpointsHarness.startAsync(t);
    const watch = new WatchFixture();
    const seams = ServiceSeams.system.withWatch(watch.open).withJournals(file => new ScriptedJournal(file, async record => {
      if (record.type === JournalRecordType.Cleaning)
        await writeFile(await RestoreFolder.of(harness).asideOfAsync("a.txt"), "written after it was moved aside");
    }));
    return new WatchedCapture(harness, await harness.createServiceAsync(seams), watch);
  }

  public async captureAsync(paths: readonly string[] | null = null): Promise<Checkpoint> {
    const result = await this.service.captureAsync(new CaptureRequest(this.harness.reference, null, null, paths));
    assert.ok(!Object.isNull(result.checkpoint));
    return result.checkpoint;
  }

  // A capture by a service with no watch, which walks the whole folder.
  public async walkAsync(): Promise<Checkpoint> {
    const result = await (await this.harness.createServiceAsync(ServiceSeams.system)).captureAsync(new CaptureRequest(this.harness.reference, null, null, null));
    assert.ok(!Object.isNull(result.checkpoint));
    return result.checkpoint;
  }

  // How each capture so far found the folder: "watched walk" or "walk", with the paths it walked.
  public methods(): readonly string[] {
    return CheckpointsContext.messagesOf(this.harness.context.log).filter(t => t.startsWith("Capture of")).map(t => {
      const method = t.includes(" watched walk ") ? "watched walk" : "walk";
      return `${method}, ${/paths walked (\d+)/.exec(t)?.[1] ?? "no count"}`;
    });
  }

  // The counts and walks each capture so far made, in their order.
  public phasesOfWalks(): readonly (readonly string[])[] {
    return CheckpointsContext.messagesOf(this.harness.context.log).filter(t => t.startsWith("Capture of"))
      .map(t => Array.from(t.matchAll(/[;,] ((?:watched |given up )?walk|count) \d+ ms/g), u => u[1] ?? ""));
  }

  // How many files each capture so far read.
  public reads(): readonly number[] {
    return CheckpointsContext.messagesOf(this.harness.context.log).filter(t => t.startsWith("Capture of")).map(t => Number(/files read (\d+)/.exec(t)?.[1] ?? Number.NaN));
  }

  // What a checkpoint holds, but its id and time: each tree entry and its record's lists.
  public async holdingsAsync(checkpoint: Checkpoint): Promise<string> {
    const tree = [...(await this.harness.treeAsync(checkpoint))].filter(([t]) => t !== "checkpoint.json").map(([t, u]) => `${t} ${u.mode} ${u.objectId}`).sort();
    const record = await this.harness.recordAsync(checkpoint);
    return JSON.stringify([tree, record.emptyFolders, record.links.map(t => t.toJson()), record.checkpoint.unreadPaths.map(t => t.toJson()),
      record.ignoreRules?.toJson() ?? null, record.paths, record.largeFiles.map(t => t.toJson())]);
  }
}

describe("CheckpointCapture with the folder's watch", { concurrency: true }, () => {
  it("walks only the paths the watch saw change since its base, finding what a walk of the whole folder finds after edits, adds, deletes, renames and folders that come or go", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", "*.log\n");
    for (const name of ["a.txt", "b.txt", "same.txt", "sub/c.txt", "gone/d.txt", "keep.log"])
      await harness.writeAsync(name, name);
    await mkdir(path.join(harness.folder, "empty"));
    await watched.captureAsync();
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("new.txt", "new");
    await rm(path.join(harness.folder, "b.txt"));
    await rename(path.join(harness.folder, "sub", "c.txt"), path.join(harness.folder, "sub", "e.txt"));
    await rm(path.join(harness.folder, "gone"), { recursive: true });
    await rm(path.join(harness.folder, "empty"), { recursive: true });
    await harness.writeAsync("came/f.txt", "f");
    await mkdir(path.join(harness.folder, "came", "inner"));
    await harness.writeAsync("x.log", "ignored");
    watched.watch.change("a.txt", "new.txt", "b.txt", "sub/c.txt", "sub/e.txt", "gone", "empty", "came", "x.log");

    const second = await watched.captureAsync();
    const walked = await watched.walkAsync();

    assert.deepEqual(watched.methods(), ["walk, 6", "watched walk, 4", "walk, 6"]);
    assert.equal(await watched.holdingsAsync(second), await watched.holdingsAsync(walked));
    assert.deepEqual((await harness.compareAsync(second, walked)).changes, []);
  });

  it("walks nothing when the watch saw no change, and the whole folder when another capture wrote the newest checkpoint", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    await watched.captureAsync();
    const unchanged = await watched.captureAsync();
    const unchangedWalked = await watched.walkAsync();
    await watched.captureAsync();
    await harness.writeAsync("b.txt", "beta 2");
    await harness.checkpointAsync("Elsewhere", ["b.txt"]);
    const afterOther = await watched.captureAsync();
    const walked = await watched.walkAsync();

    assert.deepEqual(watched.methods(), ["walk, 2", "watched walk, 0", "walk, 2", "walk, 2", "walk, 1", "walk, 2", "walk, 2"]);
    assert.equal(await watched.holdingsAsync(unchanged), await watched.holdingsAsync(unchangedWalked));
    assert.equal(await watched.holdingsAsync(afterOther), await watched.holdingsAsync(walked));
  });

  it("walks the whole folder after a restore's recovery wrote a checkpoint newer than the one the index names", async t => {
    const watched = await WatchedCapture.startRecoveringAsync(t);
    const { harness } = watched;
    const { checkpoint } = await PreparedRestore.prepareAsync(harness);
    await watched.captureAsync();
    const restored = await harness.restoreAsync(await harness.planAsync(checkpoint), watched.service);
    const afterRecovery = await watched.captureAsync();
    const walked = await watched.walkAsync();

    assert.equal(restored.recovered?.label, "Recovered after restore");
    assert.deepEqual(watched.methods().slice(-2), ["walk, 7", "walk, 7"]);
    assert.equal(await watched.holdingsAsync(afterRecovery), await watched.holdingsAsync(walked));
  });

  it("walks again a path the base couldn't read or record, so a large file not yet settled at the base is kept once it settles", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("large.bin", Buffer.alloc(10 * 1024 * 1024 + 1));
    const unsettled = await watched.captureAsync();
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const settled = await watched.captureAsync();
    const walked = await watched.walkAsync();

    assert.deepEqual(watched.methods(), ["walk, 2", "watched walk, 1", "walk, 2"]);
    assert.deepEqual((await harness.recordAsync(unsettled)).largeFiles.map(u => u.path), []);
    assert.deepEqual((await harness.recordAsync(settled)).largeFiles.map(u => u.path), ["large.bin"]);
    assert.equal(await watched.holdingsAsync(settled), await watched.holdingsAsync(walked));
  });

  it("reports a folder deleted while the watch's paths are walked as missing, and takes no checkpoint", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("sub/a.txt", "a");
    await watched.captureAsync();
    await harness.writeAsync("sub/b.txt", "b");
    watched.watch.change("sub");
    ListingFixture.beforeListing(t, new ListingMoment(() => path.join(harness.folder, "sub"), async () => await rm(harness.folder, { recursive: true })));
    const result = await watched.service.captureAsync(new CaptureRequest(harness.reference, null, null, null));

    assert.deepEqual([result.outcome, result.checkpoint], [CaptureOutcome.FolderMissing, null]);
    assert.equal((await harness.listAsync()).length, 1);
  });

  it("reads again no file a watched capture read once the file has settled, as the index takes that capture's start", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    await watched.captureAsync();
    await harness.writeAsync("new.txt", "new");
    const atFirstCapture = new Date(harness.clock.now());
    await utimes(path.join(harness.folder, "new.txt"), atFirstCapture, atFirstCapture);
    watched.watch.change("new.txt");
    harness.clock.tick(3_000);
    await watched.captureAsync();
    await watched.walkAsync();

    assert.deepEqual(watched.methods().map(u => u.split(",")[0]), ["walk", "watched walk", "walk"]);
    assert.deepEqual(watched.reads(), [1, 1, 0]);
  });

  it("reads again at the next whole walk only a file written just before a whole capture that a watched one carried unread, not those it read", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    const atFirstCapture = new Date(harness.clock.now());
    await utimes(path.join(harness.folder, "a.txt"), atFirstCapture, atFirstCapture);
    await watched.captureAsync();
    await harness.writeAsync("new.txt", "new");
    await utimes(path.join(harness.folder, "new.txt"), atFirstCapture, atFirstCapture);
    watched.watch.change("new.txt");
    harness.clock.tick(Math.max(3_000, Date.now() + 3_000 - harness.clock.now()));
    await watched.captureAsync();
    harness.clock.tick(3_000);
    await watched.walkAsync();

    assert.deepEqual(watched.methods().map(u => u.split(",")[0]), ["walk", "watched walk", "walk"]);
    assert.deepEqual(watched.reads(), [1, 1, 1]);
  });

  it("walks the whole folder before the watch names a base, with a base in another mode, after an ignore file changes, and once the watch may have missed a change", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    await watched.captureAsync();
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await watched.captureAsync();
    await watched.captureAsync();
    await harness.writeAsync(".gitignore", "*.log\n");
    watched.watch.change(".gitignore");
    await watched.captureAsync();
    watched.watch.missChanges();
    await watched.captureAsync();
    await watched.captureAsync();

    assert.deepEqual(watched.methods().map(t => t.split(",")[0]), ["walk", "walk", "watched walk", "walk", "walk", "watched walk"]);
  });

  for (const followsFirst of [true, false])
    it(`walks the whole folder after a change of mode with a capture of one file in between, ${followsFirst ? "from leaving out ignored files to every file" : "from every file to leaving out ignored files"}`, async t => {
      const watched = await WatchedCapture.startAsync(t);
      const { harness } = watched;
      harness.context.settings.write("checkpoints.followIgnoreFiles", followsFirst);
      await harness.writeAsync(".gitignore", "*.log\n");
      await harness.writeAsync("a.txt", "alpha");
      await harness.writeAsync("run.log", "ignored");
      await watched.captureAsync();
      harness.context.settings.write("checkpoints.followIgnoreFiles", !followsFirst);

      await watched.captureAsync(["a.txt"]);
      const whole = await watched.captureAsync();
      const next = await watched.captureAsync();

      const walked = await watched.walkAsync();
      assert.equal((await harness.treeAsync(whole)).has("files/run.log"), followsFirst);
      assert.equal(await watched.holdingsAsync(whole), await watched.holdingsAsync(walked));
      assert.equal(await watched.holdingsAsync(next), await watched.holdingsAsync(walked));
      assert.deepEqual(watched.methods().map(u => u.split(",")[0]).slice(0, 4), ["walk", "walk", "walk", "watched walk"]);
    });

  it("walks the whole folder when a folder that went or came holds an ignore file or a repository, finding what a walk finds", async t => {
    const watched = await WatchedCapture.startAsync(t);
    const { harness } = watched;
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync("b/.gitignore", "*.tmp\n");
    await harness.writeAsync("b/data.tmp", "data");
    await harness.writeAsync("plain/p.txt", "plain");
    await watched.captureAsync();
    await rm(path.join(harness.folder, "plain"), { recursive: true });
    watched.watch.change("plain");
    await watched.captureAsync();
    await rename(path.join(harness.folder, "b"), path.join(harness.root, "b-away"));
    watched.watch.change("b");
    const went = await watched.captureAsync();
    const wentWalked = await watched.walkAsync();
    await mkdir(path.join(harness.root, "c-incoming", ".git"), { recursive: true });
    await writeFile(path.join(harness.root, "c-incoming", ".git", "HEAD"), "ref: refs/heads/main\n");
    await writeFile(path.join(harness.root, "c-incoming", ".gitignore"), "*.tmp\n");
    await writeFile(path.join(harness.root, "c-incoming", "x.tmp"), "x");
    await rename(path.join(harness.root, "c-incoming"), path.join(harness.folder, "c"));
    watched.watch.change("c");
    const came = await watched.captureAsync();
    const cameWalked = await watched.walkAsync();

    assert.deepEqual(watched.methods().map(t => t.split(",")[0]), ["walk", "watched walk", "walk", "walk", "walk", "walk"]);
    assert.deepEqual(watched.phasesOfWalks().slice(1, 3), [["count", "watched walk"], ["count", "given up walk", "count", "walk"]]);
    assert.deepEqual([await watched.holdingsAsync(went), await watched.holdingsAsync(came)], [await watched.holdingsAsync(wentWalked), await watched.holdingsAsync(cameWalked)]);
  });
});
