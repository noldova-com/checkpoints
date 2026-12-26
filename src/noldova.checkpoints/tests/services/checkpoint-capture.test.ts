/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { appendFileSync, linkSync, lutimesSync, mkdirSync, renameSync, rmSync, symlinkSync, truncateSync, unlinkSync, utimesSync } from "node:fs";
import { chmod, lstat, mkdir, readFile, readlink, rm, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";

import "@noldova/context.core";
import {
  CaptureMode, CaptureOutcome, CaptureRequest, ChangeStatus, KeepReason, KeptPath, ReadOutcome, RestoreOutcome, UnreadPath, UnreadReason, type CaptureResult, type Checkpoint
} from "@noldova/checkpoints.protocol";

import { GitExitedException } from "../../src/api/index.ts";
import { FolderIndex } from "../../src/models/folder-index.ts";
import { AccessFixture } from "../fixtures/access.fixture.ts";
import { CaseFixture } from "../fixtures/case.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { DatabaseLock } from "../fixtures/database-lock.fixture.ts";
import { JsonFixture } from "../fixtures/json.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

class NestedClonesFixture {
  public static readonly partSize: number = 10 * 1024 * 1024;
  public static readonly partCount: number = 103;

  public static async writeAsync(harness: CheckpointsHarness): Promise<void> {
    await harness.writeAsync("app/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("app/.gitignore", "node_modules/\n_build/\n");
    await harness.writeAsync("app/src/a.ts", "alpha");
    await harness.writeAsync("app/_build/a.js", "built");
    for (let count = 0; count < NestedClonesFixture.partCount; count++)
      truncateSync(await harness.writeAsync(`app/node_modules/pkg/part-${String(count).padStart(3, "0")}.bin`, ""), NestedClonesFixture.partSize);
    await harness.writeAsync("tool/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("tool/.gitignore", "_build/\n");
    await harness.writeAsync("tool/b.ts", "beta");
    await harness.writeAsync("tool/_build/b.js", "built");
  }
}

describe("CheckpointCapture", { concurrency: true }, () => {
  const watchContents = (harness: CheckpointsHarness, action: (count: number) => void): void => {
    let count = 0;
    harness.context.watchInput = (command, chunk) => {
      if (command === "fast-import" && chunk.startsWith("blob\ndata "))
        action(++count);
    };
  };

  const earlierPathsAsync = async (harness: CheckpointsHarness, checkpoint: Checkpoint): Promise<readonly unknown[]> =>
    JsonFixture.listOf(JsonFixture.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString())["earlierPaths"]);

  it("reports a folder whose path is missing, or isn't a folder, and keeps no store for it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await rm(harness.folder, { recursive: true });
    const missing = await harness.captureAsync(null);
    await writeFile(harness.folder, "a file");
    const file = await harness.captureAsync(null);

    assert.deepEqual([missing.outcome, missing.checkpoint, file.outcome], [CaptureOutcome.FolderMissing, null, CaptureOutcome.FolderMissing]);
    assert.deepEqual(harness.context.requests, []);
  });

  it("keeps every file under files/ but each .git, with the checkpoint and its record beside them", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync(".git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("lib/.git", "gitdir: ../.git/modules/lib\n");
    await harness.writeAsync("lib/x.ts", "x");
    await harness.writeAsync(".git~", "kept");
    await harness.writeAsync("src/empty.txt", "");
    await mkdir(path.join(harness.folder, "logs"));

    const checkpoint = await harness.checkpointAsync("Turn 3");

    const tree = await harness.treeAsync(checkpoint);
    assert.deepEqual([...tree.keys()].sort(), ["checkpoint.json", "files/.git~", "files/a.txt", "files/lib/x.ts", "files/src/empty.txt"]);
    assert.equal((await harness.contentAsync(checkpoint, "files/a.txt")).toString(), "alpha");
    assert.equal((await harness.contentAsync(checkpoint, "files/.git~")).toString(), "kept");
    assert.equal(tree.get("files/a.txt")?.mode, "100644");
    assert.deepEqual(JSON.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString()), {
      formatVersion: 5, checkpoint: checkpoint.toJson(), emptyFolders: ["logs"], links: [], ignoreRules: null, earlierPaths: [], paths: null
    });
    assert.equal(checkpoint.label, "Turn 3");
    assert.equal(checkpoint.mode, CaptureMode.EveryFile);
    assert.equal(checkpoint.time.getTime(), harness.clock.now());
  });

  it("names the module as the commit's author and committer, with the capture's time, and the checkpoint in its message", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const checkpoint = await harness.checkpointAsync(null);

    const commit = (await harness.gitAsync(["cat-file", "commit", `refs/checkpoints/${checkpoint.id}`])).toString("utf8");
    const seconds = Math.floor(checkpoint.time.getTime() / 1000);

    assert.match(commit, new RegExp(`\\nauthor Checkpoints <checkpoints@noldova\\.invalid> ${seconds} \\+0000\\n`));
    assert.match(commit, new RegExp(`\\ncommitter Checkpoints <checkpoints@noldova\\.invalid> ${seconds} \\+0000\\n`));
    assert.match(commit, new RegExp(`\\n\\nCheckpoint ${checkpoint.id}$`));
  });

  it("keeps a link as a link, with its target", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await mkdir(path.join(harness.folder, "real"));
    await symlink(path.join(harness.folder, "real"), path.join(harness.folder, "out"), "junction");

    const checkpoint = await harness.checkpointAsync(null);
    const tree = await harness.treeAsync(checkpoint);
    const target = await readlink(path.join(harness.folder, "out"), { encoding: "buffer" });

    assert.equal(tree.get("files/out")?.mode, "120000");
    assert.deepEqual(await harness.contentAsync(checkpoint, "files/out"), target);
  });

  it("keeps a file its owner may run as executable", { skip: process.platform === "win32" ? "Windows keeps no executable bit" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await chmod(await harness.writeAsync("run.sh", "#!/bin/sh\n"), 0o755);

    const tree = await harness.treeAsync(await harness.checkpointAsync(null));

    assert.equal(tree.get("files/run.sh")?.mode, "100755");
  });

  it("writes the index with each file's metadata and object, and the folder's path, once the checkpoint exists", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = await harness.writeAsync("a.txt", "alpha");

    const checkpoint = await harness.checkpointAsync(null);
    const tree = await harness.treeAsync(checkpoint);
    const stats = await lstat(location, { bigint: true });
    const index = await harness.readStoreFileAsync("index");

    assert.deepEqual([index["start"], index["checkpoint"]], [String(harness.clock.fileTime()), checkpoint.id]);
    assert.deepEqual(index["entries"], [{
      path: "a.txt",
      kind: "File",
      size: "5",
      modified: String(stats.mtimeNs),
      changed: String(stats.ctimeNs),
      fileId: `${stats.dev}:${stats.ino}`,
      objectId: tree.get("files/a.txt")?.objectId
    }]);
    assert.deepEqual(await harness.readStoreFileAsync("folder.json"), { formatVersion: 1, path: harness.folder });
  });

  it("writes only the paths changed since the checkpoint its index was written for, giving the tree a capture writing every path gives", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("a.txt", "a");
    await harness.writeAsync("same.txt", "same");
    await harness.writeAsync("gone.txt", "gone");
    await harness.writeAsync("was-file", "file");
    await harness.writeAsync("was-folder/z.txt", "z");
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "a 2");
    await harness.writeAsync("new.txt", "new");
    await rm(path.join(harness.folder, "gone.txt"));
    await rm(path.join(harness.folder, "was-file"));
    await harness.writeAsync("was-file/y.txt", "y");
    await rm(path.join(harness.folder, "was-folder"), { recursive: true });
    await harness.writeAsync("was-folder", "now a file");
    let commit = "";
    harness.context.watchInput = (command, chunk) => {
      if (command === "fast-import" && chunk.startsWith("commit "))
        commit = chunk;
    };

    const second = await harness.checkpointAsync(null);
    const written = commit.split("\n").filter(u => /^(?:M |D |deleteall)/u.test(u)).map(u => u.replace(/ [0-9a-f]{40} /u, " ")).sort();
    await rm(path.join(harness.store, "index"));
    const whole = await harness.checkpointAsync(null);
    const treeOf = async (checkpoint: Checkpoint): Promise<readonly (readonly [string, string])[]> =>
      [...await harness.treeAsync(checkpoint)].filter(([u]) => u !== "checkpoint.json").map(([u, v]) => [u, `${v.mode} ${v.objectId}`]);

    assert.deepEqual(written, [
      "D \"files/gone.txt\"", "D \"files/was-file\"", "D \"files/was-folder/z.txt\"", "D \"rules\"",
      "M 100644 \"files/a.txt\"", "M 100644 \"files/new.txt\"", "M 100644 \"files/was-file/y.txt\"", "M 100644 \"files/was-folder\""
    ]);
    assert.deepEqual(await treeOf(second), await treeOf(whole));
  });

  it("stores each file whole, spending no time on its difference from the one before it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const lines = Array.from({ length: 200 }, (_, line) => `line ${line} of a long text\n`).join("");
    for (let count = 0; count < 120; count++)
      await harness.writeAsync(`text-${count}.txt`, `${lines}text ${count}\n`);

    await harness.captureAsync(null);
    const stored = (await harness.gitAsync(["cat-file", "--batch-all-objects", "--batch-check=%(objecttype) %(deltabase)"])).toString().trim().split("\n");
    const packed = (await harness.gitAsync(["count-objects", "-v"])).toString();

    assert.match(packed, /^count: 0$/mu);
    assert.equal(stored.filter(u => u.startsWith("blob ")).length, 121);
    assert.deepEqual(stored.filter(u => !u.endsWith(` ${"0".repeat(40)}`)), []);
  });

  it("names the object the index holds for a file it still vouches for, without reading the file again", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    const first = await harness.checkpointAsync(null);
    const tree = await harness.treeAsync(first);
    const index = await harness.readStoreFileAsync("index");
    const later = CheckpointsHarness.vouchingStartOf(index);
    const entries = JsonFixture.objectsOf(index["entries"]).map(u => u["path"] === "a.txt" ? { ...u, objectId: tree.get("files/b.txt")?.objectId } : u);
    await writeFile(path.join(harness.store, "index"), JSON.stringify({ formatVersion: 1, start: later, entries }));
    let sent = 0;
    watchContents(harness, () => sent++);

    const second = await harness.checkpointAsync(null);

    assert.equal(sent, 0);
    assert.equal((await harness.contentAsync(second, "files/a.txt")).toString(), "beta");
  });

  it("reads again a file rewritten since the last capture, at the same size", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    const index = await harness.readStoreFileAsync("index");
    await writeFile(path.join(harness.store, "index"), JSON.stringify({ ...index, start: CheckpointsHarness.vouchingStartOf(index) }));
    await writeFile(location, "omega");

    const second = await harness.checkpointAsync(null);

    assert.equal((await harness.contentAsync(second, "files/a.txt")).toString(), "omega");
  });

  it("reads a file again when it turns out longer or shorter than the walk read, and keeps it as it then stays", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const longer = await harness.writeAsync("a.txt", "alpha");
    const shorter = await harness.writeAsync("b.txt", "beta");
    watchContents(harness, count => {
      if (count === 1)
        appendFileSync(longer, " and more");
      if (count === 3)
        truncateSync(shorter, 2);
    });

    const checkpoint = await harness.checkpointAsync(null);

    assert.equal((await harness.contentAsync(checkpoint, "files/a.txt")).toString(), "alpha and more");
    assert.equal((await harness.contentAsync(checkpoint, "files/b.txt")).toString(), "be");
    assert.deepEqual(checkpoint.unreadPaths, []);
  });

  it("reads a file again when it changed between the walk and its reading", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const changed = await harness.writeAsync("b.txt", "beta");
    watchContents(harness, count => {
      if (count === 1)
        appendFileSync(changed, "!");
    });

    const checkpoint = await harness.checkpointAsync(null);

    assert.equal((await harness.contentAsync(checkpoint, "files/b.txt")).toString(), "beta!");
  });

  it("lists a file that changes at each of three readings as Changing, and keeps no content for it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = await harness.writeAsync("busy.log", "line\n");
    watchContents(harness, () => appendFileSync(location, "line\n"));

    const checkpoint = await harness.checkpointAsync(null);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("busy.log", UnreadReason.Changing, null)]);
    assert.equal((await harness.treeAsync(checkpoint)).has("files/busy.log"), false);
    assert.deepEqual((await harness.readStoreFileAsync("index"))["entries"], []);
  });

  it("lists a file that became something else while it was read as Changing", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = await harness.writeAsync("a.txt", "alpha");
    watchContents(harness, () => {
      appendFileSync(location, "!");
      renameSync(location, `${location}.old`);
      mkdirSync(location);
    });

    const checkpoint = await harness.checkpointAsync(null);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("a.txt", UnreadReason.Changing, null)]);
  });

  it("leaves out a file or a link that went away before it was read, or while it was read and changed", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const moved = await harness.writeAsync("a.txt", "alpha");
    const deleted = await harness.writeAsync("b.txt", "beta");
    await mkdir(path.join(harness.folder, "real"));
    await symlink(path.join(harness.folder, "real"), path.join(harness.folder, "c"), "junction");
    watchContents(harness, count => {
      if (count === 1) {
        renameSync(moved, path.join(harness.root, "a.txt"));
        appendFileSync(path.join(harness.root, "a.txt"), "!");
        rmSync(deleted);
        unlinkSync(path.join(harness.folder, "c"));
      }
    });

    const checkpoint = await harness.checkpointAsync(null);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()], ["checkpoint.json"]);
    assert.deepEqual(checkpoint.unreadPaths, []);
  });

  it("lists a file the system won't let it read as Denied, and keeps the rest", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const secret = await harness.writeAsync("secret.txt", "s");
    await harness.writeAsync("open.txt", "o");

    await AccessFixture.whileDeniedAsync(secret, async () => {
      const checkpoint = await harness.checkpointAsync(null);

      assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("secret.txt", UnreadReason.Denied, null)]);
      assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/open.txt"]);
    });
  });

  it("keeps the paths the walk couldn't read with those the reading couldn't", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("closed/x.txt", "x");
    const location = await harness.writeAsync("z.log", "z");
    watchContents(harness, () => appendFileSync(location, "z"));

    await AccessFixture.whileDeniedAsync(path.join(harness.folder, "closed"), async () => {
      const checkpoint = await harness.checkpointAsync(null);

      assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("closed", UnreadReason.Denied, null), new UnreadPath("z.log", UnreadReason.Changing, null)]);
    });
  });

  it("gives a folder with no files a checkpoint with nothing under files/, and a capture with nothing changed a new one", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const empty = await harness.checkpointAsync("empty");
    await harness.writeAsync("a.txt", "alpha");
    const first = await harness.checkpointAsync("one");
    const second = await harness.checkpointAsync("two");

    assert.deepEqual([...(await harness.treeAsync(empty)).keys()], ["checkpoint.json"]);
    assert.notEqual(second.id, first.id);
    assert.equal(second.label, "two");
    assert.equal((await harness.treeAsync(second)).get("files/a.txt")?.objectId, (await harness.treeAsync(first)).get("files/a.txt")?.objectId);
  });

  it("leaves no checkpoint and no new index when fast-import fails, here on an object an index naming no checkpoint holds", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    const index = await readFile(path.join(harness.store, "index"), "utf8");
    await writeFile(path.join(harness.store, "index"), index.replace(/"objectId":"[0-9a-f]+"/, `"objectId":"${"1".repeat(40)}"`)
      .replace(/"start":"\d+"/, `"start":"${CheckpointsHarness.vouchingStartOf(JsonFixture.parse(index))}"`).replace(/"checkpoint":"[^"]+"/, `"checkpoint":null`));
    const broken = await readFile(path.join(harness.store, "index"), "utf8");

    await assert.rejects(harness.captureAsync(null), (error: unknown) => error instanceof GitExitedException && error.command === "fast-import");
    assert.equal((await harness.listAsync()).length, 1);
    assert.equal(await readFile(path.join(harness.store, "index"), "utf8"), broken);
  });

  it("takes no checkpoint where the store's volume lacks 2 GiB free beyond the new and changed files, and answers the space free and needed", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const margin = 2 * 1024 * 1024 * 1024;
    let free = margin + 8;
    const read: string[] = [];
    const service = await harness.createServiceAsync(ServiceSeams.system.withReadFree(async location => {
      read.push(location);
      return free;
    }));
    const captureAsync = async (): Promise<CaptureResult> => await service.captureAsync(new CaptureRequest(harness.reference, null));
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");

    const short = await captureAsync();
    free = margin + 9;
    const taken = await captureAsync();
    const index = await harness.readStoreFileAsync("index");
    await writeFile(path.join(harness.store, "index"), JSON.stringify({ ...index, start: CheckpointsHarness.vouchingStartOf(index) }));
    await harness.writeAsync("b.txt", "beta!");
    free = margin + 4;
    const changedShort = await captureAsync();
    free = margin + 5;
    const changedTaken = await captureAsync();

    assert.deepEqual([short.outcome, short.checkpoint, short.spaceFree, short.spaceNeeded], [CaptureOutcome.LowDiskSpace, null, margin + 8, margin + 9]);
    assert.deepEqual([changedShort.outcome, changedShort.spaceFree, changedShort.spaceNeeded], [CaptureOutcome.LowDiskSpace, margin + 4, margin + 5]);
    assert.deepEqual([taken.outcome, changedTaken.outcome, taken.spaceFree, taken.spaceNeeded], [CaptureOutcome.Captured, CaptureOutcome.Captured, null, null]);
    assert.deepEqual((await harness.listAsync()).map(u => u.id), [changedTaken.checkpoint?.id, taken.checkpoint?.id]);
    assert.deepEqual(new Set(read), new Set([harness.store]));
  });

  it("stops a capture whose store's volume falls below the margin while its content streams, and leaves the store as it was", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const margin = 2 * 1024 * 1024 * 1024;
    const part = 10 * 1024 * 1024;
    const large = 7 * part;
    let reads = 0;
    const service = await harness.createServiceAsync(ServiceSeams.system.withReadFree(async () => ++reads === 3 ? margin : margin + large + 1024));
    await harness.writeAsync("a.txt", "alpha");
    const first = await service.captureAsync(new CaptureRequest(harness.reference, null));
    const index = await harness.readStoreFileAsync("index");
    await writeFile(path.join(harness.store, "index"), JSON.stringify({ ...index, start: CheckpointsHarness.vouchingStartOf(index) }));
    const settledAsync = async (): Promise<readonly (readonly [string, string | null])[]> =>
      (await harness.snapshotAsync(harness.store)).filter(([u]) => !u.startsWith("git/objects/pack/tmp_pack_"));
    const store = await settledAsync();
    await harness.writeAsync("b.txt", "beta");
    for (let count = 0; count < 7; count++)
      await harness.writeAsync(`large-${count}.bin`, Buffer.alloc(part, count));

    const result = await service.captureAsync(new CaptureRequest(harness.reference, null));

    assert.deepEqual([result.outcome, result.checkpoint, result.spaceFree, result.spaceNeeded], [CaptureOutcome.LowDiskSpace, null, margin, margin + large + 4]);
    assert.equal(reads, 3);
    assert.deepEqual((await harness.listAsync()).map(u => u.id), [first.checkpoint?.id]);
    assert.deepEqual(await settledAsync(), store);
  });

  it("takes a capture whose 64 MiB step falls on its final write, checking no space there, since fast-import completes there, and keeps its objects", async t => {
    const margin = 2 * 1024 * 1024 * 1024;
    const interval = 64 * 1024 * 1024;
    const unmetered = ["feature done\n", "\ncheckpoint\nget-mark :1\n"];
    const countSent = (harness: CheckpointsHarness): (() => number) => {
      let sent = 0;
      harness.context.watchInput = (command, chunk) => {
        if (command === "fast-import" && !unmetered.includes(chunk))
          sent += chunk.length;
      };
      return () => sent;
    };
    const part = 10 * 1024 * 1024;
    const writePartsAsync = async (harness: CheckpointsHarness, last: number): Promise<void> => {
      for (let count = 0; count < 6; count++)
        await harness.writeAsync(`part-${count}.bin`, Buffer.alloc(part, count));
      await harness.writeAsync("part-6.bin", Buffer.alloc(last, 6));
    };
    const probe = await CheckpointsHarness.startAsync(t);
    const probeSent = countSent(probe);
    const probeService = await probe.createServiceAsync(ServiceSeams.system.withReadFree(async () => margin + interval * 2));
    const probeLast = interval - 4096 - 6 * part;
    await writePartsAsync(probe, probeLast);
    assert.equal((await probeService.captureAsync(new CaptureRequest(probe.reference, null))).outcome, CaptureOutcome.Captured);
    const last = probeLast + interval - probeSent();
    const harness = await CheckpointsHarness.startAsync(t);
    const sent = countSent(harness);
    let reads = 0;
    const service = await harness.createServiceAsync(ServiceSeams.system.withReadFree(async () => ++reads === 1 ? margin + interval * 2 : margin - 1));
    await writePartsAsync(harness, last);

    const result = await service.captureAsync(new CaptureRequest(harness.reference, null));

    assert.equal(sent(), interval);
    assert.deepEqual([result.outcome, reads], [CaptureOutcome.Captured, 1]);
    assert.ok(!Object.isNull(result.checkpoint));
    const object = (await harness.treeAsync(result.checkpoint)).get("files/part-6.bin")?.objectId ?? "";
    assert.equal((await harness.gitAsync(["cat-file", "-s", object])).toString("utf8").trim(), String(last));
  });

  it("follows the ignore files while the setting is on: keeps what they don't ignore, each .gitignore under rules/, and how it matched", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("a.log", "log");
    await harness.writeAsync("vendor/lib/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("vendor/lib/.gitignore", "*.tmp\n");
    await harness.writeAsync("vendor/lib/b.log", "kept");
    await harness.writeAsync("vendor/lib/b.tmp", "left out");

    const checkpoint = await harness.checkpointAsync(null);

    const tree = await harness.treeAsync(checkpoint);
    assert.deepEqual([...tree.keys()].sort(), [
      "checkpoint.json", "files/.gitignore", "files/a.txt", "files/vendor/lib/.gitignore", "files/vendor/lib/b.log", "rules/.gitignore",
      "rules/vendor/lib/.gitignore"
    ]);
    assert.equal(tree.get("rules/.gitignore")?.objectId, tree.get("files/.gitignore")?.objectId);
    assert.equal((await harness.contentAsync(checkpoint, "rules/vendor/lib/.gitignore")).toString(), "*.tmp\n");
    assert.equal(checkpoint.mode, CaptureMode.IgnoreFiles);
    assert.deepEqual(JSON.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString())["ignoreRules"], {
      ignoresCase: await CaseFixture.ignoresCaseAsync(), repositoryFolders: ["vendor/lib"], paths: null
    });
  });

  it("follows the ignore files by default, leaving out each nested clone's ignored build output and counting only the files it keeps toward the 1 GiB limit", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.forgetSetting("checkpoints.followIgnoreFiles");
    await NestedClonesFixture.writeAsync(harness);

    const result = await harness.captureAsync(null);

    assert.ok(!Object.isNull(result.checkpoint));
    assert.deepEqual([result.outcome, result.checkpoint.mode, result.contentSize], [CaptureOutcome.Captured, CaptureMode.IgnoreFiles, null]);
    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), [
      "checkpoint.json", "files/app/.gitignore", "files/app/src/a.ts", "files/tool/.gitignore", "files/tool/b.ts", "rules/app/.gitignore", "rules/tool/.gitignore"
    ]);
  });

  it("takes every file, ignored build output included, once the person turns following the ignore files off, and so refuses those clones as over 1 GiB", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.forgetSetting("checkpoints.followIgnoreFiles");
    harness.context.settings.write("checkpoints.followIgnoreFiles", false);
    await NestedClonesFixture.writeAsync(harness);

    const result = await harness.captureAsync(null);

    assert.deepEqual([result.outcome, result.checkpoint, (result.contentSize ?? 0) > NestedClonesFixture.partCount * NestedClonesFixture.partSize],
      [CaptureOutcome.TooLarge, null, true]);
    assert.deepEqual(await harness.listAsync(), []);
  });

  it("keeps under rules/ a .gitignore that ignores itself, which files/ doesn't hold", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", ".gitignore\n");
    await harness.writeAsync("a.txt", "alpha");

    const checkpoint = await harness.checkpointAsync(null);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "rules/.gitignore"]);
    assert.equal((await harness.contentAsync(checkpoint, "rules/.gitignore")).toString(), ".gitignore\n");
  });

  it("leaves out a file over 10 MiB as too large, keeps one of exactly 10 MiB, and its restore preview keeps the one left out once its size changed", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const limit = 10 * 1024 * 1024;
    const big = await harness.writeAsync("big.bin", "");
    truncateSync(big, limit + 1);
    truncateSync(await harness.writeAsync("edge.bin", ""), limit);
    await harness.writeAsync("a.txt", "alpha");
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());

    const checkpoint = await harness.checkpointAsync(null);
    const index = await harness.readStoreFileAsync("index");
    const unchanged = await harness.planAsync(checkpoint);
    truncateSync(big, limit + 2);
    const plan = await harness.planAsync(checkpoint);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("big.bin", UnreadReason.TooLarge, null)]);
    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/edge.bin"]);
    assert.deepEqual(JsonFixture.objectsOf(index["entries"]).map(u => u["path"]), ["a.txt", "edge.bin"]);
    assert.deepEqual([unchanged.stays, unchanged.steps], [[], []]);
    assert.deepEqual(plan.stays, [new KeptPath("big.bin", KeepReason.TooLarge)]);
    assert.deepEqual(plan.steps, []);
  });

  it("compares a file too large to read as unchanged while its size and modification time stay, and as unknown once its time moves", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const big = await harness.writeAsync("big.jsonl", "");
    truncateSync(big, 10 * 1024 * 1024 + 1);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha");
    const second = await harness.checkpointAsync(null);
    const between = await harness.compareAsync(first, second);
    const untilNow = await harness.compareAsync(second, null);
    utimesSync(big, new Date("2026-01-02T00:00:00Z"), new Date("2026-01-02T00:00:00Z"));
    const touched = await harness.compareAsync(second, null);

    assert.deepEqual(between.changes.map(u => `${u.path}|${u.status.value}`), [`a.txt|${ChangeStatus.Added.value}`]);
    assert.deepEqual(untilNow.changes, []);
    assert.deepEqual(touched.changes.map(u => `${u.path}|${u.status.value}|${u.unreadReason?.value}`),
      [`big.jsonl|${ChangeStatus.Unknown.value}|${UnreadReason.TooLarge.value}`]);
  });

  it("compares a file too large to read as unknown once another file of the same size and modification time replaced it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const time = new Date("2026-01-02T00:00:00Z");
    const big = await harness.writeAsync("big.jsonl", "");
    truncateSync(big, 10 * 1024 * 1024 + 1);
    utimesSync(big, time, time);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const checkpoint = await harness.checkpointAsync(null);
    const other = await harness.writeAsync("other.jsonl", "");
    truncateSync(other, 10 * 1024 * 1024 + 1);
    utimesSync(other, time, time);
    renameSync(other, big);
    const replaced = await harness.compareAsync(checkpoint, null);

    assert.deepEqual(replaced.changes.map(u => `${u.path}|${u.status.value}|${u.unreadReason?.value}`),
      [`big.jsonl|${ChangeStatus.Unknown.value}|${UnreadReason.TooLarge.value}`]);
  });

  it("keeps no size and times of a file too large to read changed in the two seconds before the capture's start, and compares it as unknown", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const big = await harness.writeAsync("big.jsonl", "");
    truncateSync(big, 10 * 1024 * 1024 + 1);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const near = new Date(harness.clock.now() - 1_000);
    utimesSync(big, near, near);
    const checkpoint = await harness.checkpointAsync(null);
    const record = JsonFixture.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString());
    const compared = await harness.compareAsync(checkpoint, null);

    assert.deepEqual([record["formatVersion"], record["largeFiles"]], [5, undefined]);
    assert.deepEqual(compared.changes.map(u => `${u.path}|${u.status.value}|${u.unreadReason?.value}`),
      [`big.jsonl|${ChangeStatus.Unknown.value}|${UnreadReason.TooLarge.value}`]);
  });

  it("keeps no size and times of a file too large to read that the turn changed, so the turn's checkpoint and the next compare it as unknown", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const big = await harness.writeAsync("big.jsonl", "");
    truncateSync(big, 10 * 1024 * 1024 + 1);
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() - 60_000);
    const changed = new Date(Date.now() - 30_000);
    truncateSync(big, 10 * 1024 * 1024 + 2);
    utimesSync(big, changed, changed);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));
    const record = JsonFixture.parse((await harness.contentAsync(result.checkpoint, "checkpoint.json")).toString());
    const next = await harness.checkpointAsync(null);
    const compared = await harness.compareAsync(result.checkpoint, next);

    assert.deepEqual([record["formatVersion"], record["largeFiles"]], [5, undefined]);
    assert.deepEqual(compared.changes.map(u => `${u.path}|${u.status.value}|${u.unreadReason?.value}`),
      [`big.jsonl|${ChangeStatus.Unknown.value}|${UnreadReason.TooLarge.value}`]);
  });

  it("lists a file that grows past 10 MiB once the walk has seen it as too large, without reading it again", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const grows = await harness.writeAsync("grows.bin", "small");
    await harness.writeAsync("z.txt", "zeta");
    let blobs = 0;
    watchContents(harness, count => {
      blobs = count;
      if (count === 1)
        truncateSync(grows, 10 * 1024 * 1024 + 1);
    });

    const checkpoint = await harness.checkpointAsync(null);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("grows.bin", UnreadReason.TooLarge, null)]);
    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/z.txt"]);
    assert.equal(blobs, 2);
  });

  it("takes no checkpoint when the content it would add is over 1 GiB, and gives that size and the limit", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const size = 10 * 1024 * 1024;
    for (let count = 0; count < 103; count++)
      truncateSync(await harness.writeAsync(`part-${String(count).padStart(3, "0")}.bin`, ""), size);

    const result = await harness.captureAsync(null);

    assert.deepEqual([result.outcome, result.checkpoint, result.spaceFree, result.spaceNeeded, result.contentSize, result.contentLimit],
      [CaptureOutcome.TooLarge, null, null, null, 103 * size, 1024 * 1024 * 1024]);
    assert.deepEqual(await harness.listAsync(), []);
  });

  it("keeps the earlier copy of a file changed at or after the turn's start, leaves out a file new since then, and its restore preview names the earlier copies", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    await utimes(await harness.writeAsync("a.txt", "alpha!"), asOf, asOf);
    await utimes(await harness.writeAsync("c.txt", "gamma"), asOf, asOf);
    await harness.writeAsync("b.txt", "beta!");

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));
    const earlier = await earlierPathsAsync(harness, result.checkpoint);
    const plan = await harness.planAsync(result.checkpoint);

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/b.txt"]);
    assert.equal((await harness.contentAsync(result.checkpoint, "files/a.txt")).toString(), "alpha");
    assert.equal((await harness.contentAsync(result.checkpoint, "files/b.txt")).toString(), "beta!");
    assert.deepEqual(result.checkpoint.unreadPaths, []);
    assert.deepEqual(earlier, ["a.txt"]);
    assert.deepEqual(plan.steps.map(u => u.path).sort(), ["a.txt", "c.txt"]);
    assert.deepEqual(plan.earlierPaths, ["a.txt"]);
  });

  it("counts a file changed within two seconds before the turn's start as the turn's, since a filesystem may keep times to two seconds, and reads one changed earlier", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("near.txt", "near");
    await harness.writeAsync("far.txt", "far");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    const near = new Date(asOf.getTime() - 1_500);
    const far = new Date(asOf.getTime() - 2_500);
    await utimes(await harness.writeAsync("near.txt", "near!"), near, near);
    await utimes(await harness.writeAsync("far.txt", "far!"), far, far);

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));

    assert.equal((await harness.contentAsync(result.checkpoint, "files/near.txt")).toString(), "near");
    assert.equal((await harness.contentAsync(result.checkpoint, "files/far.txt")).toString(), "far!");
  });

  it("keeps the earlier copy of each file changed since the last turn when the clock stepped back between turns", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha!");
    await harness.writeAsync("b.txt", "beta");

    const result = await harness.captureAsync(null, new Date(Date.now() - 3_600_000));
    assert.ok(!Object.isNull(result.checkpoint));

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt"]);
    assert.equal((await harness.contentAsync(result.checkpoint, "files/a.txt")).toString(), "alpha");
  });

  it("keeps the earlier copy of a file the turn deletes while the capture reads, and leaves out a new one it deletes", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("b.txt", "beta");
    await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha!");
    await harness.writeAsync("b.txt", "beta!");
    await harness.writeAsync("n.txt", "new");
    watchContents(harness, count => {
      if (count === 1) {
        unlinkSync(path.join(harness.folder, "b.txt"));
        unlinkSync(path.join(harness.folder, "n.txt"));
      }
    });

    const result = await harness.captureAsync(null, new Date(Date.now() + 60_000));
    assert.ok(!Object.isNull(result.checkpoint));
    const earlier = await earlierPathsAsync(harness, result.checkpoint);

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/b.txt"]);
    assert.equal((await harness.contentAsync(result.checkpoint, "files/a.txt")).toString(), "alpha!");
    assert.equal((await harness.contentAsync(result.checkpoint, "files/b.txt")).toString(), "beta");
    assert.deepEqual(result.checkpoint.unreadPaths, []);
    assert.deepEqual(earlier, ["b.txt"]);
  });

  it("keeps the earlier copy of a file the turn rewrites, or a link it retargets, while the capture reads it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    for (const name of ["one", "two", "three"])
      await mkdir(path.join(harness.folder, name));
    const file = await harness.writeAsync("a.txt", "alpha");
    const link = path.join(harness.folder, "out");
    await symlink(path.join(harness.folder, "one"), link, "junction");
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha!");
    await unlink(link);
    await symlink(path.join(harness.folder, "two"), link, "junction");
    const asOf = new Date(Date.now() + 60_000);
    watchContents(harness, count => {
      if (count === 1) {
        appendFileSync(file, " by the turn");
        utimesSync(file, asOf, asOf);
        unlinkSync(link);
        symlinkSync(path.join(harness.folder, "three"), link, "junction");
        lutimesSync(link, asOf, asOf);
      }
    });

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));

    assert.equal((await harness.contentAsync(result.checkpoint, "files/a.txt")).toString(), "alpha");
    assert.deepEqual(await harness.contentAsync(result.checkpoint, "files/out"), await harness.contentAsync(first, "files/out"));
    assert.deepEqual(await earlierPathsAsync(harness, result.checkpoint), ["a.txt", "out"]);
  });

  it("keeps the earlier copy of a file the turn replaced by a folder, and leaves out what the folder holds", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a", "alpha");
    await harness.writeAsync("b", "beta");
    await harness.writeAsync("c.txt", "gamma");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    await rm(path.join(harness.folder, "a"));
    await rm(path.join(harness.folder, "b"));
    const added = await harness.writeAsync("a/x.txt", "x");
    await mkdir(path.join(harness.folder, "a", "empty"));
    await mkdir(path.join(harness.folder, "b"));
    await utimes(added, asOf, asOf);
    await utimes(path.join(harness.folder, "a"), asOf, asOf);
    await utimes(path.join(harness.folder, "b"), asOf, asOf);

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));
    const record = JsonFixture.parse((await harness.contentAsync(result.checkpoint, "checkpoint.json")).toString());
    const index = await harness.readStoreFileAsync("index");

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/a", "files/b", "files/c.txt"]);
    assert.equal((await harness.contentAsync(result.checkpoint, "files/a")).toString(), "alpha");
    assert.deepEqual([...(await earlierPathsAsync(harness, result.checkpoint))].sort(), ["a", "b"]);
    assert.deepEqual(record["emptyFolders"], []);
    assert.deepEqual(JsonFixture.objectsOf(index["entries"]).map(u => u["path"]).sort(), ["a", "b", "c.txt"]);
  });

  it("keeps a folder the person put in place of a file before the turn, by a file in it older than the turn's start, with what the turn added left out", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("notes", "the file");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    const before = new Date(asOf.getTime() - 3_600_000);
    await rm(path.join(harness.folder, "notes"));
    await utimes(await harness.writeAsync("notes/a.md", "the person's"), before, before);
    await utimes(await harness.writeAsync("notes/b.md", "the turn's"), asOf, asOf);
    await utimes(path.join(harness.folder, "notes"), asOf, asOf);

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/notes/a.md"]);
    assert.deepEqual(await earlierPathsAsync(harness, result.checkpoint), []);
  });

  it("keeps the earlier copy of a file deleted from a folder changed at or after the turn's start, a whole deleted folder's too, and none from an older folder", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("keep/a.txt", "alpha");
    await harness.writeAsync("keep/stays.txt", "stays");
    await harness.writeAsync("old/b.txt", "beta");
    await harness.writeAsync("old/stays.txt", "stays");
    await harness.writeAsync("gone/c.txt", "gamma");
    await harness.writeAsync("gone/deep/d.txt", "delta");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    const before = new Date(asOf.getTime() - 3_600_000);
    await rm(path.join(harness.folder, "keep", "a.txt"));
    await rm(path.join(harness.folder, "old", "b.txt"));
    await rm(path.join(harness.folder, "gone"), { recursive: true });
    await utimes(path.join(harness.folder, "keep"), asOf, asOf);
    await utimes(path.join(harness.folder, "old"), before, before);
    await utimes(harness.folder, asOf, asOf);

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));
    const earlier = await earlierPathsAsync(harness, result.checkpoint);

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(),
      ["checkpoint.json", "files/gone/c.txt", "files/gone/deep/d.txt", "files/keep/a.txt", "files/keep/stays.txt", "files/old/stays.txt"]);
    assert.deepEqual([...earlier].sort(), ["gone/c.txt", "gone/deep/d.txt", "keep/a.txt"]);
  });

  it("brings back no earlier copy of a file under a folder the walk can't read", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("closed/x.txt", "x");
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    await utimes(harness.folder, asOf, asOf);

    await AccessFixture.whileDeniedAsync(path.join(harness.folder, "closed"), async () => {
      const result = await harness.captureAsync(null, asOf);
      assert.ok(!Object.isNull(result.checkpoint));

      assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt"]);
      assert.deepEqual(result.checkpoint.unreadPaths, [new UnreadPath("closed", UnreadReason.Denied, null)]);
      assert.deepEqual(await earlierPathsAsync(harness, result.checkpoint), []);
    });
  });

  it("brings back no earlier copy of a path the ignore files now ignore, a file or one under an ignored folder", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.log", "log");
    await harness.writeAsync("vendor/x.ts", "x");
    await harness.writeAsync("a.txt", "alpha");
    await harness.checkpointAsync(null);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", "*.log\nvendor/\n");
    const asOf = new Date(Date.now() + 60_000);
    await utimes(harness.folder, asOf, asOf);

    const result = await harness.captureAsync(null, asOf);
    assert.ok(!Object.isNull(result.checkpoint));
    const earlier = await earlierPathsAsync(harness, result.checkpoint);

    assert.deepEqual([...(await harness.treeAsync(result.checkpoint)).keys()].sort(), ["checkpoint.json", "files/.gitignore", "files/a.txt", "rules/.gitignore"]);
    assert.deepEqual(earlier, []);
  });

  it("keeps the given paths as they are now, an absent one as absent, and every other path as the last checkpoint had it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    await harness.writeAsync("d.txt", "delta");
    await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "alpha 2");
    await harness.writeAsync("src/b.txt", "beta 2");
    await rm(path.join(harness.folder, "d.txt"));
    await harness.writeAsync("e.txt", "epsilon");

    const checkpoint = await harness.checkpointAsync("Before discard", ["src", "d.txt", "f.txt"]);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/src/b.txt", "files/src/c.txt"]);
    assert.deepEqual([(await harness.contentAsync(checkpoint, "files/a.txt")).toString(), (await harness.contentAsync(checkpoint, "files/src/b.txt")).toString()],
      ["alpha", "beta 2"]);
    assert.deepEqual(JSON.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString())["paths"], ["src", "d.txt", "f.txt"]);
  });

  it("keeps the empty folders and the files left out as too large outside the paths as the last checkpoint had them, so a compare shows only the paths changing", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("src/b.txt", "beta");
    await mkdir(path.join(harness.folder, "logs"));
    truncateSync(await harness.writeAsync("big.bin", ""), 10 * 1024 * 1024 + 1);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    const whole = await harness.checkpointAsync(null);
    await harness.writeAsync("src/b.txt", "beta 2");

    const checkpoint = await harness.checkpointAsync("Before discard", ["src"]);
    const sinceWhole = await harness.compareAsync(whole, checkpoint);
    const untilNow = await harness.compareAsync(checkpoint, null);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("big.bin", UnreadReason.TooLarge, null)]);
    assert.deepEqual(sinceWhole.changes.map(u => `${u.path}|${u.status.value}`), [`src/b.txt|${ChangeStatus.Modified.value}`]);
    assert.deepEqual(untilNow.changes.map(u => `${u.path}|${u.status.value}`), []);
  });

  it("writes its own start to the index, smudging an entry outside the paths that was racy so its file is still read again, and when there was no index", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const settled = await CheckpointsHarness.startAsync(t);
    const first = await CheckpointsHarness.startAsync(t);
    for (const each of [harness, settled]) {
      await each.writeAsync("a.txt", "alpha");
      await each.writeAsync("src/b.txt", "beta");
      each.clock.tick(Date.now() + 3_000 - each.clock.now());
    }
    await first.writeAsync("src/b.txt", "beta");
    const atCapture = new Date(harness.clock.now());
    await utimes(path.join(harness.folder, "a.txt"), atCapture, atCapture);
    await harness.checkpointAsync(null);
    await settled.checkpointAsync(null);
    harness.clock.tick(5_000);
    settled.clock.tick(5_000);

    for (const each of [harness, settled, first])
      await each.checkpointAsync("Before discard", ["src"]);
    const index = FolderIndex.fromJson(await harness.readStoreFileAsync("index"));
    const settledIndex = FolderIndex.fromJson(await settled.readStoreFileAsync("index"));

    for (const each of [harness, settled, first])
      assert.equal((await each.readStoreFileAsync("index"))["start"], String(each.clock.fileTime()));
    assert.deepEqual([index.entries.map(u => u.path), index.entries.filter(u => u.changed === -1n).map(u => u.path),
      settledIndex.entries.filter(u => u.changed === -1n).map(u => u.path)], [["a.txt", "src/b.txt"], ["a.txt"], []]);
  });

  it("keeps the earlier copy only of a path inside the given ones that is gone since the turn's start", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    await rm(path.join(harness.folder, "a.txt"));
    await rm(path.join(harness.folder, "src", "c.txt"));
    await utimes(path.join(harness.folder, "src"), asOf, asOf);
    await utimes(harness.folder, asOf, asOf);

    const result = await harness.captureAsync("Before discard", asOf, ["src"]);
    const checkpoint = result.checkpoint ?? assert.fail("The capture took no checkpoint.");

    assert.deepEqual(JsonFixture.listOf(JsonFixture.parse((await harness.contentAsync(checkpoint, "checkpoint.json")).toString())["earlierPaths"]), ["src/c.txt"]);
    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt", "files/src/b.txt", "files/src/c.txt"]);
  });

  const filesAsync = async (harness: CheckpointsHarness, checkpoint: Checkpoint): Promise<readonly string[]> =>
    [...(await harness.treeAsync(checkpoint)).keys()].filter(t => t.startsWith("files/")).sort();

  const changesAsync = async (harness: CheckpointsHarness, checkpoint: Checkpoint): Promise<readonly string[]> =>
    (await harness.compareAsync(checkpoint, null)).changes.map(t => `${t.path}|${t.status.value}`);

  const indexedAsync = async (harness: CheckpointsHarness): Promise<readonly string[]> =>
    FolderIndex.fromJson(await harness.readStoreFileAsync("index")).entries.map(t => t.path).sort();

  it("drops the file a given path is now under, so the next whole capture keeps the folder's files, after a restart too", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs", "a file");
    await harness.writeAsync("same.txt", "same");
    await harness.checkpointAsync(null);
    await rm(path.join(harness.folder, "docs"));
    await harness.writeAsync("docs/sub/a.txt", "alpha");
    await harness.writeAsync("docs/b.txt", "beta");

    const limited = await harness.checkpointAsync("Before discard", ["docs/sub/a.txt"]);
    const saved = await harness.readStoreFileAsync("index");
    await harness.deactivateAsync();
    await harness.activateAsync();
    const whole = await harness.checkpointAsync(null);

    assert.deepEqual(await filesAsync(harness, limited), ["files/docs/sub/a.txt", "files/same.txt"]);
    assert.deepEqual(JsonFixture.objectsOf(saved["entries"]).map(u => u["path"]).sort(), ["docs/sub/a.txt", "same.txt"]);
    assert.equal(saved["checkpoint"], limited.id);
    assert.deepEqual(await filesAsync(harness, whole), ["files/docs/b.txt", "files/docs/sub/a.txt", "files/same.txt"]);
    assert.deepEqual(await changesAsync(harness, whole), []);
  });

  it("keeps the file a given path names when it became a folder since the turn's start, whatever that folder holds", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs", "a file");
    await harness.checkpointAsync(null);
    const asOf = new Date(Date.now() + 60_000);
    await rm(path.join(harness.folder, "docs"));
    await mkdir(path.join(harness.folder, "docs", "empty"), { recursive: true });
    truncateSync(await harness.writeAsync("docs/big", ""), 10 * 1024 * 1024 + 1);
    await utimes(path.join(harness.folder, "docs", "big"), asOf, asOf);
    await utimes(path.join(harness.folder, "docs", "empty"), asOf, asOf);
    await utimes(path.join(harness.folder, "docs"), asOf, asOf);
    await utimes(harness.folder, asOf, asOf);

    const result = await harness.captureAsync("Before discard", asOf, ["docs"]);
    const checkpoint = result.checkpoint ?? assert.fail("The capture took no checkpoint.");
    const record = await harness.recordAsync(checkpoint);

    assert.equal((await harness.contentAsync(checkpoint, "files/docs")).toString(), "a file");
    assert.deepEqual([record.earlierPaths, record.emptyFolders, checkpoint.unreadPaths, record.largeFiles], [["docs"], [], [], []]);
    assert.deepEqual(await indexedAsync(harness), ["docs"]);
  });

  it("keeps the folder's files at the next capture when the saved index holds the file as well as what is under it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs/a.txt", "alpha");
    await harness.writeAsync("same.txt", "same");
    await harness.checkpointAsync(null);
    const index = await harness.readStoreFileAsync("index");
    const saved = FolderIndex.fromJson(index);
    const [entry] = saved.entries;
    assert.ok(!Object.isUndefined(entry));
    const old = { ...entry.toJson(), path: "docs" };
    await writeFile(path.join(harness.store, "index"), JSON.stringify({ ...index, entries: [old, ...saved.entries.map(u => u.toJson())] }));

    const limited = await harness.checkpointAsync("Before discard", ["same.txt"]);
    const whole = await harness.checkpointAsync(null);

    assert.deepEqual(await filesAsync(harness, limited), ["files/docs/a.txt", "files/same.txt"]);
    assert.deepEqual(await filesAsync(harness, whole), ["files/docs/a.txt", "files/same.txt"]);
    assert.deepEqual(await indexedAsync(harness), ["docs/a.txt", "same.txt"]);
  });

  it("drops what the last checkpoint said of a file left out as too large, or of a link, once a given path is under it", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await mkdir(path.join(harness.folder, "target"));
    await symlink(path.join(harness.folder, "target"), path.join(harness.folder, "link"), "junction");
    truncateSync(await harness.writeAsync("big", ""), 10 * 1024 * 1024 + 1);
    harness.clock.tick(Date.now() + 3_000 - harness.clock.now());
    await harness.checkpointAsync(null);
    await rm(path.join(harness.folder, "big"));
    await rm(path.join(harness.folder, "link"));
    await harness.writeAsync("big/a.txt", "alpha");
    await harness.writeAsync("link/b.txt", "beta");

    const checkpoint = await harness.checkpointAsync("Before discard", ["big/a.txt", "link/b.txt"]);
    const record = await harness.recordAsync(checkpoint);
    await harness.writeAsync("big/a.txt", "alpha 2");

    assert.deepEqual([record.checkpoint.unreadPaths, record.largeFiles, record.links], [[], [], []]);
    assert.deepEqual(await filesAsync(harness, checkpoint), ["files/big/a.txt", "files/link/b.txt"]);
    assert.deepEqual(await changesAsync(harness, checkpoint), [`big/a.txt|${ChangeStatus.Modified.value}`]);
  });

  it("goes on naming a path it couldn't read as unread when a given path is under it, as it may be a folder with more in it", { skip: AccessFixture.isRoot ? "root reads past any file mode" : false }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs/a.txt", "alpha");
    await harness.writeAsync("docs/b.txt", "beta");
    await AccessFixture.whileDeniedAsync(path.join(harness.folder, "docs"), async () => {
      await harness.checkpointAsync(null);
    });

    const checkpoint = await harness.checkpointAsync("Before discard", ["docs/a.txt"]);

    assert.deepEqual(checkpoint.unreadPaths.map(u => u.path), ["docs"]);
  });

  it("keeps the file as the last checkpoint had it while nothing under the folder is captured", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs", "a file");
    await harness.checkpointAsync(null);
    await rm(path.join(harness.folder, "docs"));
    await harness.writeAsync("docs/b.txt", "beta");

    const limited = await harness.checkpointAsync("Before discard", ["docs/gone.txt"]);
    const whole = await harness.checkpointAsync(null);

    assert.deepEqual([await filesAsync(harness, limited), await filesAsync(harness, whole)], [["files/docs"], ["files/docs/b.txt"]]);
  });

  it("keeps a folder that became a file as the last checkpoint had it but for the given path, and the file at the next whole capture", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("docs/a.txt", "alpha");
    await harness.writeAsync("docs/b.txt", "beta");
    await harness.checkpointAsync(null);
    await rm(path.join(harness.folder, "docs"), { recursive: true });
    await harness.writeAsync("docs", "a file");

    const limited = await harness.checkpointAsync("Before discard", ["docs/a.txt"]);
    const named = await harness.checkpointAsync("Before discard", ["docs"]);
    const whole = await harness.checkpointAsync(null);

    assert.deepEqual(await filesAsync(harness, limited), ["files/docs/b.txt"]);
    assert.deepEqual([await filesAsync(harness, named), await filesAsync(harness, whole)], [["files/docs"], ["files/docs"]]);
    assert.deepEqual(await changesAsync(harness, whole), []);
  });

  const openDatabase = (harness: CheckpointsHarness): DatabaseSync => {
    const folder = path.join(harness.dataFolder, "modules", "notes");
    mkdirSync(folder, { recursive: true });
    const database = new DatabaseSync(path.join(folder, "notes.sqlite"));
    database.exec("PRAGMA journal_mode = WAL; CREATE TABLE notes (text TEXT) STRICT;");
    return database;
  };

  it("leaves the lock of one of the app's databases in place through a capture, a compare, a read and a restore of a folder that holds it", { skip: DatabaseLock.skip }, async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    using database = openDatabase(harness);
    const location = path.join(harness.dataFolder, "modules", "notes", "notes.sqlite");
    linkSync(location, path.join(harness.folder, "notes.sqlite"));
    await harness.writeAsync("a.txt", "alpha");
    const states = [DatabaseLock.stateOf(location)];

    const checkpoint = await harness.checkpointAsync(null);
    states.push(DatabaseLock.stateOf(location));
    database.exec("PRAGMA user_version = 1;");
    await harness.writeAsync("a.txt", "changed");
    await harness.compareAsync(checkpoint, null);
    states.push(DatabaseLock.stateOf(location));
    await harness.readAsync(checkpoint, "notes.sqlite", "now");
    states.push(DatabaseLock.stateOf(location));
    await harness.restoreAsync(await harness.planAsync(checkpoint));
    states.push(DatabaseLock.stateOf(location));

    assert.deepEqual(states, ["held", "held", "held", "held", "held"]);
  });

  it("lists one of the app's databases among the paths it couldn't read, keeps every other file, and leaves the database as it is in a restore", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("notes.sqlite", "a file of an earlier day");
    const earlier = await harness.checkpointAsync(null);
    using database = openDatabase(harness);
    database.exec("INSERT INTO notes VALUES ('kept');");
    const linked = path.join(harness.folder, "notes.sqlite");
    unlinkSync(linked);
    linkSync(path.join(harness.dataFolder, "modules", "notes", "notes.sqlite"), linked);
    await harness.writeAsync("a.txt", "changed");

    const checkpoint = await harness.checkpointAsync(null);
    const compared = await harness.compareAsync(earlier, null);
    const read = await harness.readAsync(earlier, "notes.sqlite", "now");
    const plan = await harness.planAsync(earlier);
    const before = await lstat(linked, { bigint: true });
    const restored = await harness.restoreAsync(plan);

    assert.deepEqual(checkpoint.unreadPaths, [new UnreadPath("notes.sqlite", UnreadReason.Denied, null)]);
    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/a.txt"]);
    assert.deepEqual(compared.changes.map(u => [u.path, u.status]), [["a.txt", ChangeStatus.Modified], ["notes.sqlite", ChangeStatus.Unknown]]);
    assert.equal(read.outcome, ReadOutcome.Unknown);
    assert.deepEqual(plan.stays, [new KeptPath("notes.sqlite", KeepReason.Unread)]);
    assert.deepEqual([restored.outcome, await harness.fileTextAsync("a.txt")], [RestoreOutcome.Restored, "alpha"]);
    const after = await lstat(linked, { bigint: true });
    assert.deepEqual([after.ino, after.mtimeNs, database.prepare("SELECT text FROM notes").get()?.["text"]], [before.ino, before.mtimeNs, "kept"]);
  });
});
