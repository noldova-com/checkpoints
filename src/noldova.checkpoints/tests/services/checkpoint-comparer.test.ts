/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { chmod, mkdir, readFile, readlink, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import {
  CaptureRequest, Change, ChangeSide, ChangeStatus, type Checkpoint, CompareMethod, CompareOutcome, CompareRequest, type CompareResult, PathKind, UnreadReason
} from "@noldova/checkpoints.protocol";

import type { CheckpointsHost } from "../../src/services/checkpoints-host.ts";
import { Clock } from "../../src/services/clock.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";
import { AccessFixture } from "../fixtures/access.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { FileEventsFixture } from "../fixtures/file-events.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchFixture } from "../fixtures/watch.fixture.ts";

class Watched {
  public readonly harness: CheckpointsHarness;
  public readonly service: CheckpointsHost;
  public readonly watch: WatchFixture;

  private constructor(harness: CheckpointsHarness, service: CheckpointsHost, watch: WatchFixture) {
    this.harness = harness;
    this.service = service;
    this.watch = watch;
  }

  public static async startAsync(t: TestContext): Promise<Watched> {
    const harness = await CheckpointsHarness.startAsync(t);
    const watch = new WatchFixture();
    return new Watched(harness, await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open)), watch);
  }

  public async captureAsync(): Promise<Checkpoint> {
    const result = await this.service.captureAsync(new CaptureRequest(this.harness.reference, null, null, null));
    assert.ok(!Object.isNull(result.checkpoint));
    return result.checkpoint;
  }

  public async compareAsync(from: Checkpoint | string): Promise<CompareResult> {
    return await this.service.compareAsync(new CompareRequest(this.harness.reference, Object.isString(from) ? from : from.id, null));
  }

  public async walkAsync(from: Checkpoint): Promise<CompareResult> {
    return await (await this.harness.createServiceAsync(ServiceSeams.system)).compareAsync(new CompareRequest(this.harness.reference, from.id, null));
  }
}

describe("CheckpointComparer", { concurrency: true }, () => {
  const text = (kind: PathKind, size: number): ChangeSide => new ChangeSide(kind, size, true);
  const folder = new ChangeSide(PathKind.Folder, null, false);
  const statusesOf = (changes: readonly Change[]): readonly (readonly [string, string])[] => changes.map(t => [t.path, t.status.value]);

  it("gives each change between two checkpoints in the byte order of their paths, with each side's kind, size and whether it's text", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    await harness.writeAsync("c.txt", "gamma");
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha 2");
    await rm(path.join(harness.folder, "b.txt"));
    await harness.writeAsync("d.bin", Buffer.from([1, 0, 2]));
    await mkdir(path.join(harness.folder, "logs"));
    const second = await harness.checkpointAsync(null);

    const result = await harness.compareAsync(first, second);

    assert.equal(result.outcome, CompareOutcome.Compared);
    assert.deepEqual(result.changes, [
      new Change("a.txt", ChangeStatus.Modified, text(PathKind.File, 5), text(PathKind.File, 7), null),
      new Change("b.txt", ChangeStatus.Deleted, text(PathKind.File, 4), null, null),
      new Change("d.bin", ChangeStatus.Added, null, new ChangeSide(PathKind.File, 3, false), null),
      new Change("logs", ChangeStatus.Added, null, folder, null)
    ]);
  });

  it("compares a checkpoint with the folder now, read in place, and writes nothing to the store", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("same.txt", "same");
    await harness.writeAsync("gone/x.txt", "x");
    const checkpoint = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("new.bin", Buffer.from([0, 1]));
    await rm(path.join(harness.folder, "gone"), { recursive: true });
    const objects = await harness.objectCountAsync();
    const index = await readFile(path.join(harness.store, "index"));
    const start = harness.context.requests.length;

    const result = await harness.compareAsync(checkpoint, null);

    assert.deepEqual(result.changes, [
      new Change("a.txt", ChangeStatus.Modified, text(PathKind.File, 5), text(PathKind.File, 7), null),
      new Change("gone/x.txt", ChangeStatus.Deleted, text(PathKind.File, 1), null, null),
      new Change("new.bin", ChangeStatus.Added, null, new ChangeSide(PathKind.File, 2, false), null)
    ]);
    assert.equal(await harness.objectCountAsync(), objects);
    assert.deepEqual(await readFile(path.join(harness.store, "index")), index);
    assert.deepEqual(harness.commandsSince(start), ["cat-file", "diff-tree"]);
  });

  it("reads each file of the folder now when the index is gone, and finds nothing changed in a folder that's the same", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("lib/b.txt", "beta");
    const checkpoint = await harness.checkpointAsync(null);
    await rm(path.join(harness.store, "index"));

    const result = await harness.compareAsync(checkpoint, null);

    assert.deepEqual([result.outcome, result.changes], [CompareOutcome.Compared, []]);
  });

  it("reports the folder now missing, or not a folder, while two of its checkpoints still compare", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha");
    const second = await harness.checkpointAsync(null);
    await rm(harness.folder, { recursive: true });

    const missing = await harness.compareAsync(first, null);
    const between = await harness.compareAsync(first, second);
    await writeFile(harness.folder, "a file");
    const file = await harness.compareAsync(first, null);

    assert.deepEqual([missing.outcome, missing.changes], [CompareOutcome.FolderMissing, []]);
    assert.deepEqual([file.outcome, file.changes], [CompareOutcome.FolderMissing, []]);
    assert.deepEqual(statusesOf(between.changes), [["a.txt", "Added"]]);
  });

  it("reports a checkpoint missing on either side, and for a folder never captured runs no Git", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const never = await harness.compareAsync(CheckpointsHarness.unknownId, null);
    assert.deepEqual(harness.context.requests, []);
    const checkpoint = await harness.checkpointAsync(null);

    const from = await harness.compareAsync(CheckpointsHarness.unknownId, checkpoint);
    const to = await harness.compareAsync(checkpoint, CheckpointsHarness.unknownId);
    const fromFolder = await harness.compareAsync(CheckpointsHarness.unknownId, null);

    for (const result of [never, from, to, fromFolder])
      assert.deepEqual([result.outcome, result.changes], [CompareOutcome.CheckpointMissing, []]);
  });

  it("reports a path that became another kind as KindChanged, and the paths under a new folder as added", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const real = path.join(harness.folder, "real");
    await harness.writeAsync("a", "file a");
    await harness.writeAsync("b", "file b");
    await harness.writeAsync("real/x.txt", "x");
    await symlink(real, path.join(harness.folder, "c"), "junction");
    const first = await harness.checkpointAsync(null);
    const linkSize = (await readlink(path.join(harness.folder, "c"), { encoding: "buffer" })).length;
    await rm(path.join(harness.folder, "a"));
    await symlink(real, path.join(harness.folder, "a"), "junction");
    await rm(path.join(harness.folder, "b"));
    await harness.writeAsync("b/inner.txt", "inner");
    await unlink(path.join(harness.folder, "c"));
    await harness.writeAsync("c", "file c");
    const second = await harness.checkpointAsync(null);

    const result = await harness.compareAsync(first, second);

    assert.deepEqual(result.changes, [
      new Change("a", ChangeStatus.KindChanged, text(PathKind.File, 6), text(PathKind.Link, linkSize), null),
      new Change("b", ChangeStatus.KindChanged, text(PathKind.File, 6), folder, null),
      new Change("b/inner.txt", ChangeStatus.Added, null, text(PathKind.File, 5), null),
      new Change("c", ChangeStatus.KindChanged, text(PathKind.Link, linkSize), text(PathKind.File, 6), null)
    ]);
  });

  it("reports a file that became executable, or stopped being so, as modified", { skip: process.platform === "win32" ? "Windows keeps no executable bit" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = await harness.writeAsync("run.sh", "#!/bin/sh\n");
    const plain = await harness.checkpointAsync(null);
    await chmod(location, 0o755);
    const executable = await harness.checkpointAsync(null);

    const became = await harness.compareAsync(plain, executable);
    const stopped = await harness.compareAsync(executable, plain);

    assert.deepEqual(became.changes, [new Change("run.sh", ChangeStatus.Modified, text(PathKind.File, 10), text(PathKind.Executable, 10), null)]);
    assert.deepEqual(stopped.changes, [new Change("run.sh", ChangeStatus.Modified, text(PathKind.Executable, 10), text(PathKind.File, 10), null)]);
  });

  it("reports a path either side couldn't read as Unknown, never deleted, with a folder it couldn't read standing for its paths", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const secret = await harness.writeAsync("secret.txt", "s");
    await harness.writeAsync("closed/x.txt", "x");
    await harness.writeAsync("closed/y.txt", "y");
    await harness.writeAsync("open.txt", "o");
    const first = await harness.checkpointAsync(null);

    await AccessFixture.whileDeniedAsync(secret, async () => {
      await AccessFixture.whileDeniedAsync(path.join(harness.folder, "closed"), async () => {
        await rm(path.join(harness.store, "index"));
        const now = await harness.compareAsync(first, null);
        const second = await harness.checkpointAsync(null);
        const between = await harness.compareAsync(first, second);
        const back = await harness.compareAsync(second, first);

        const unread = [
          new Change("closed", ChangeStatus.Unknown, folder, null, UnreadReason.Denied),
          new Change("secret.txt", ChangeStatus.Unknown, text(PathKind.File, 1), null, UnreadReason.Denied)
        ];
        assert.deepEqual(now.changes, unread);
        assert.deepEqual(between.changes, unread);
        assert.deepEqual(back.changes, [
          new Change("closed", ChangeStatus.Unknown, null, folder, UnreadReason.Denied),
          new Change("secret.txt", ChangeStatus.Unknown, null, text(PathKind.File, 1), UnreadReason.Denied)
        ]);
      });
    });
  });

  it("finds no .git at any depth on either side, under any name a file system takes for one", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync(".git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("lib/.git", "gitdir: ../.git/modules/lib\n");
    await harness.writeAsync("lib/x.ts", "x");
    await harness.writeAsync("deep/er/.git/config", "[core]\n");
    await harness.writeAsync("short/k.txt", "k");
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync(".git/HEAD", "changed\n");
    await harness.writeAsync(".git/new", "new");
    await harness.writeAsync("lib/.git", "changed\n");
    await harness.writeAsync("short/git~1/y", "y");
    await harness.writeAsync("deep/er/.git/config", "changed\n");
    await harness.writeAsync("deep/.GIT/z", "z");
    const second = await harness.checkpointAsync(null);

    const now = await harness.compareAsync(first, null);
    const between = await harness.compareAsync(first, second);

    assert.deepEqual([now.changes, between.changes], [[], []]);
    assert.ok([...(await harness.treeAsync(second)).keys()].every(u => !/(?:^|\/)(?:\.git|git~1)(?:\/|$)/i.test(u)));
  });

  it("gives names that aren't ASCII as the file system holds them, in their bytes' order", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const names = ["café.txt", "résumé.txt", "日本語/ファイル.txt", "emoji-😀.txt", "Ωmega/naïve.md"];
    for (const name of names)
      await harness.writeAsync(name, "one\n");
    const checkpoint = await harness.checkpointAsync(null);
    for (const name of names)
      await harness.writeAsync(name, "two\n");

    const result = await harness.compareAsync(checkpoint, null);

    const sorted = [...names].sort((u, v) => Buffer.compare(Buffer.from(u), Buffer.from(v)));
    assert.deepEqual(result.changes, sorted.map(u => new Change(u, ChangeStatus.Modified, text(PathKind.File, 4), text(PathKind.File, 4), null)));
  });

  it("gives a name with a leading dash, and one with a line feed where the system allows it, between checkpoints and against the folder now", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const names = ["-dash.txt", ...(process.platform === "win32" ? [] : ["new\nline.txt"])];
    for (const name of names)
      await harness.writeAsync(name, "one\n");
    const first = await harness.checkpointAsync(null);
    for (const name of names)
      await harness.writeAsync(name, "two\n");
    const second = await harness.checkpointAsync(null);
    for (const name of names)
      await harness.writeAsync(name, "three\n");

    const between = await harness.compareAsync(first, second);
    const now = await harness.compareAsync(first, null);

    assert.deepEqual(between.changes, names.map(u => new Change(u, ChangeStatus.Modified, text(PathKind.File, 4), text(PathKind.File, 4), null)));
    assert.deepEqual(now.changes, names.map(u => new Change(u, ChangeStatus.Modified, text(PathKind.File, 4), text(PathKind.File, 6), null)));
  });

  it("walks the folder now in the checkpoint's own mode, and leaves out on both sides what either side's rules ignore", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync(".gitignore", "*.log\nbuild/\n");
    await harness.writeAsync("sub/.gitignore", "*.tmp\n");
    await harness.writeAsync("a.txt", "a");
    await harness.writeAsync("a.log", "log");
    await harness.writeAsync("build/out.js", "out");
    await harness.writeAsync("sub/x.tmp", "tmp");
    await harness.writeAsync("nested/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("nested/n.log", "n");
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const following = await harness.checkpointAsync(null);
    harness.context.settings.write("checkpoints.followIgnoreFiles", false);
    const every = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "a 2");
    await harness.writeAsync("a.log", "log 2");
    await harness.writeAsync("new.log", "new");
    await harness.writeAsync("build/out.js", "out 2");
    await harness.writeAsync("sub/x.tmp", "tmp 2");
    await harness.writeAsync("nested/n.log", "n 2");

    const followingNow = await harness.compareAsync(following, null);
    const everyNow = await harness.compareAsync(every, null);
    const between = await harness.compareAsync(following, every);
    const back = await harness.compareAsync(every, following);
    await harness.writeAsync(".gitignore", "*.log\nbuild/\na.txt\n");
    const ignoredNow = await harness.compareAsync(following, null);

    assert.deepEqual(statusesOf(followingNow.changes), [["a.txt", "Modified"], ["nested/n.log", "Modified"]]);
    assert.deepEqual(statusesOf(everyNow.changes), [
      ["a.log", "Modified"], ["a.txt", "Modified"], ["build/out.js", "Modified"], ["nested/n.log", "Modified"], ["new.log", "Added"], ["sub/x.tmp", "Modified"]
    ]);
    assert.deepEqual([between.changes, back.changes], [[], []]);
    assert.deepEqual(statusesOf(ignoredNow.changes), [[".gitignore", "Modified"], ["nested/n.log", "Modified"]]);
  });
});

// One test at a time, so a stall of another test's work can't hold the event loop past the daemon's cookie wait.
describe("CheckpointComparer with Git's fsmonitor daemon", () => {
  it("compares through Git's fsmonitor daemon what a walk finds, and stops the daemon when the module stops", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"));
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(WatchOpeners.forPlatform(process.platform, Clock.system)));
    const reference = harness.reference;
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("sub/b.txt", "beta");
    const first = (await service.captureAsync(new CaptureRequest(reference, null, null, null))).checkpoint;
    assert.ok(!Object.isNull(first));
    const daemon = harness.context.started.find(u => u.command === "fsmonitor--daemon");
    await harness.writeAsync("a.txt", "alpha 2");
    await rm(path.join(harness.folder, "sub"), { recursive: true });
    await harness.writeAsync("new/c.txt", "gamma");

    const result = await service.compareAsync(new CompareRequest(reference, first.id, null));
    const walked = await (await harness.createServiceAsync(ServiceSeams.system)).compareAsync(new CompareRequest(reference, first.id, null));
    await service.stopAsync();
    await daemon?.owned.exited;

    FileEventsFixture.requireCookieSeen(daemon?.written.join("") ?? "");
    assert.deepEqual([result.outcome, result.method], [CompareOutcome.Compared, CompareMethod.Watch]);
    assert.deepEqual(result.changes, walked.changes);
    assert.deepEqual(result.changes.map(u => [u.path, u.status.value]), [["a.txt", "Modified"], ["new/c.txt", "Added"], ["sub/b.txt", "Deleted"]]);
    assert.equal(daemon?.isRunning, false);
  });
});

describe("CheckpointComparer through Git's fsmonitor daemon, reached through a link", { concurrency: true }, () => {
  it("compares through Git's fsmonitor daemon for a folder and a store reached through a link, seeing its cookie file's event", async t => {
    const harness = await CheckpointsHarness.startAsync(t, true);
    await FileEventsFixture.requireTimelyAsync(path.join(harness.root, "file-events"));
    const service = await harness.createServiceAsync(ServiceSeams.system.withWatch(WatchOpeners.forPlatform(process.platform, Clock.system)));
    await harness.writeAsync("a.txt", "alpha");
    const first = (await service.captureAsync(new CaptureRequest(harness.reference, null, null, null))).checkpoint;
    assert.ok(!Object.isNull(first));
    const daemon = harness.context.started.find(u => u.command === "fsmonitor--daemon");
    await harness.writeAsync("a.txt", "alpha 2");

    const result = await service.compareAsync(new CompareRequest(harness.reference, first.id, null));
    await service.stopAsync();
    await daemon?.owned.exited;

    FileEventsFixture.requireCookieSeen(daemon?.written.join("") ?? "");
    assert.deepEqual([result.outcome, result.method], [CompareOutcome.Compared, CompareMethod.Watch]);
    assert.deepEqual(result.changes.map(u => [u.path, u.status.value]), [["a.txt", "Modified"]]);
    assert.equal(harness.context.started.filter(u => u.command === "fsmonitor--daemon").length, 1);
  });
});

describe("CheckpointComparer with the folder's watch", { concurrency: true }, () => {
  it("compares only the paths changed since the watch's base and those that differ from it, finding what a walk of the whole folder finds, and says it watched", async t => {
    const watched = await Watched.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    await harness.writeAsync("same.txt", "same");
    await harness.writeAsync("sub/c.txt", "gamma");
    await harness.writeAsync("large.bin", Buffer.alloc(10 * 1024 * 1024 + 1));
    await mkdir(path.join(harness.folder, "kept-empty"));
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const first = await watched.captureAsync();
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("x.txt", "new since the first");
    watched.watch.change("a.txt", "x.txt");
    await watched.captureAsync();
    await harness.writeAsync("b.txt", "beta 2");
    await rm(path.join(harness.folder, "sub"), { recursive: true });
    await mkdir(path.join(harness.folder, "empty"));
    await harness.writeAsync("new/d.txt", "delta");
    await harness.writeAsync("new/large.bin", Buffer.alloc(10 * 1024 * 1024 + 1));
    watched.watch.change("b.txt", "sub", "empty", "new");

    const result = await watched.compareAsync(first);
    const walked = await watched.walkAsync(first);

    assert.deepEqual([result.outcome, result.method, walked.method], [CompareOutcome.Compared, CompareMethod.Watch, CompareMethod.Walk]);
    assert.deepEqual(result.changes, walked.changes);
    assert.deepEqual(result.changes.map(u => [u.path, u.status.value]), [
      ["a.txt", "Modified"], ["b.txt", "Modified"], ["empty", "Added"], ["new/d.txt", "Added"], ["new/large.bin", "Unknown"],
      ["sub/c.txt", "Deleted"], ["x.txt", "Added"]
    ]);
  });

  it("names no unchanged file beside a changed one, in any folder above it", async t => {
    const watched = await Watched.startAsync(t);
    const { harness } = watched;
    const names = ["top.txt", "outer/beside.txt", "outer/other/o.txt", "outer/inner/beside.txt", "outer/inner/deep/a.txt", "outer/inner/deep/beside.txt",
      "outer/inner/deep/gone.txt"];
    for (const name of names)
      await harness.writeAsync(name, name);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const first = await watched.captureAsync();
    await harness.writeAsync("outer/inner/deep/a.txt", "changed");
    await rm(path.join(harness.folder, "outer/inner/deep/gone.txt"));
    await harness.writeAsync("outer/new.txt", "new");
    watched.watch.change("outer/inner/deep/a.txt", "outer/inner/deep/gone.txt", "outer/new.txt");

    const result = await watched.compareAsync(first);
    const walked = await watched.walkAsync(first);

    assert.deepEqual([result.method, walked.method], [CompareMethod.Watch, CompareMethod.Walk]);
    assert.deepEqual(result.changes.map(u => [u.path, u.status.value]), [
      ["outer/inner/deep/a.txt", "Modified"], ["outer/inner/deep/gone.txt", "Deleted"], ["outer/new.txt", "Added"]
    ]);
    assert.deepEqual(result.changes, walked.changes);
  });

  it("walks the whole folder before a capture names the watch's base, after the watch forgets its base at an ignore file's change, and when the base was captured in another mode", async t => {
    const watched = await Watched.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    const unwatched = await harness.checkpointAsync(null);
    const before = await watched.compareAsync(unwatched);
    const first = await watched.captureAsync();
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await watched.captureAsync();
    const otherMode = await watched.compareAsync(first);
    harness.context.settings.write("checkpoints.followIgnoreFiles", false);
    await watched.captureAsync();
    await harness.writeAsync(".gitignore", "*.log\n");
    watched.watch.change(".gitignore");
    const ended = await watched.compareAsync(first);

    assert.deepEqual([before, otherMode, ended].map(u => [u.outcome, u.method]), Array.from({ length: 3 }, () => [CompareOutcome.Compared, CompareMethod.Walk]));
    assert.deepEqual(ended.changes.map(u => u.path), [".gitignore"]);
  });

  it("walks the whole folder when a folder that went or came holds an ignore file, whose rules then change with no change of their own", async t => {
    const watched = await Watched.startAsync(t);
    const { harness } = watched;
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync("b/data.tmp", "data");
    await harness.writeAsync("plain/p.txt", "plain");
    const first = await watched.captureAsync();
    await harness.writeAsync("b/.gitignore", "*.tmp\n");
    watched.watch.change("b/.gitignore");
    await watched.captureAsync();
    await rm(path.join(harness.folder, "plain"), { recursive: true });
    watched.watch.change("plain");
    const plain = await watched.compareAsync(first);
    const plainWalked = await watched.walkAsync(first);
    await rename(path.join(harness.folder, "b"), path.join(harness.root, "b-away"));
    watched.watch.change("b");
    const went = await watched.compareAsync(first);
    const wentWalked = await watched.walkAsync(first);
    await mkdir(path.join(harness.root, "c-incoming"));
    await writeFile(path.join(harness.root, "c-incoming", ".gitignore"), "*.tmp\n");
    await writeFile(path.join(harness.root, "c-incoming", "x.tmp"), "x");
    await rename(path.join(harness.root, "c-incoming"), path.join(harness.folder, "c"));
    watched.watch.change("c");
    const came = await watched.compareAsync(first);
    const walked = await watched.walkAsync(first);

    assert.deepEqual([plain, went, came].map(u => u.method), [CompareMethod.Watch, CompareMethod.Walk, CompareMethod.Walk]);
    assert.deepEqual([plain.changes, went.changes, came.changes], [plainWalked.changes, wentWalked.changes, walked.changes]);
    assert.ok(went.changes.some(u => u.path === "b/data.tmp" && u.status.value === "Deleted"));
    assert.ok(came.changes.some(u => u.path === "c/.gitignore") && !came.changes.some(u => u.path === "c/x.tmp"));
  });

  it("finds no checkpoint it doesn't know and no folder that moved away, with the watch's base named", async t => {
    const watched = await Watched.startAsync(t);
    const { harness } = watched;
    await harness.writeAsync("a.txt", "alpha");
    const first = await watched.captureAsync();
    const unknown = await watched.compareAsync(CheckpointsHarness.unknownId);
    await rename(harness.folder, `${harness.folder}-moved`);
    t.after(() => rm(`${harness.folder}-moved`, { recursive: true, force: true }));
    const moved = await watched.compareAsync(first);

    assert.deepEqual([unknown, moved].map(u => [u.outcome, u.changes, u.method]), [[CompareOutcome.CheckpointMissing, [], CompareMethod.Walk], [CompareOutcome.FolderMissing, [], CompareMethod.Walk]]);
  });
});
