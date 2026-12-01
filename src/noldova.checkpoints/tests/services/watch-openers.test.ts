/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";

import { TreeWatch } from "../../src/services/tree-watch.ts";
import { WatchOpeners } from "../../src/services/watch-openers.ts";

// A /proc with the inotify limits and this process's descriptors, one of them a folder that can't be read as a file.
async function procAsync(t: TestContext, watches: string, queue: string, ...descriptors: readonly string[]): Promise<string> {
  const proc = await realpath(await mkdtemp(path.join(tmpdir(), "proc-")));
  t.after(() => rm(proc, { recursive: true, force: true }));
  await mkdir(path.join(proc, "sys", "fs", "inotify"), { recursive: true });
  await mkdir(path.join(proc, "self", "fdinfo", "unreadable"), { recursive: true });
  await writeFile(path.join(proc, "sys", "fs", "inotify", "max_user_watches"), watches);
  await writeFile(path.join(proc, "sys", "fs", "inotify", "max_queued_events"), queue);
  for (const [n, text] of descriptors.entries())
    await writeFile(path.join(proc, "self", "fdinfo", String(n)), text);
  return proc;
}

describe("WatchOpeners", { concurrency: true }, () => {
  it("reads the watches left as the system's limit less the inotify watches this process holds, and the queue's limit", async t => {
    const proc = await procAsync(t, "10\n", "16384\n", "pos:\t0\nflags:\t02\n", "pos:\t0\ninotify wd:1 ino:2 sdev:3\ninotify wd:2 ino:4 sdev:3\n");

    assert.deepEqual([await WatchOpeners.readWatchesLeftAsync(proc), await WatchOpeners.readQueueLimitAsync(proc)], [8, 16384]);
  });

  it("takes a limit it can't read as a number as none", async t => {
    const proc = await procAsync(t, "unlimited\n", "\n", "inotify wd:1 ino:2 sdev:3\n");

    assert.deepEqual([await WatchOpeners.readWatchesLeftAsync(proc), await WatchOpeners.readQueueLimitAsync(proc)], [-1, 0]);
  });

  it("watches a folder only on Linux, while the system has a watch left for each of its folders", async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "watched-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    await mkdir(path.join(folder, "a"));
    const open = WatchOpeners.forPlatform("linux", await procAsync(t, "3\n", "16384\n", "inotify wd:1 ino:2 sdev:3\n"));
    const full = WatchOpeners.forPlatform("linux", await procAsync(t, "2\n", "16384\n", "inotify wd:1 ino:2 sdev:3\n"));
    assert.ok(!Object.isNull(open) && !Object.isNull(full));

    const watch = await open(folder, () => undefined, () => undefined);
    t.after(() => watch?.close());

    assert.ok(watch instanceof TreeWatch);
    assert.equal(await full(folder, () => undefined, () => undefined), null);
    assert.deepEqual([WatchOpeners.forPlatform("darwin"), WatchOpeners.forPlatform("win32")], [null, null]);
  });
});
