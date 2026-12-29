/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, symlink, truncate, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { CaptureMode } from "@noldova/checkpoints.protocol";

import type { WalkedEntry } from "../../src/models/walked-entry.ts";
import { AppDatabases } from "../../src/services/app-databases.ts";
import { FolderLimit } from "../../src/services/folder-limit.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { WalkedFolder } from "../fixtures/walked-folder.fixture.ts";

const uncancelled = new AbortController().signal;
const countsAll = (): boolean => true;

describe("FolderWalker's count", { concurrency: true }, () => {
  for (const mode of [CaptureMode.EveryFile, CaptureMode.IgnoreFiles])
    it(`counts the files a walk finds, and the size of each once, in the mode ${mode.value}`, async t => {
      const folder = await WalkedFolder.createAsync(t, "a.txt", "build/out.js", "clone/.git/config", "clone/src/deep/x.ts", "clone/build/kept.js", "z.log");
      await writeFile(path.join(folder, ".gitignore"), "/build/\n*.log\n");
      await writeFile(path.join(folder, "clone", ".gitignore"), "!*.log\n");
      await writeFile(path.join(folder, "clone", "y.log"), "kept by the clone's own rules");
      await mkdir(path.join(folder, "empty"));
      await symlink(path.join(folder, "clone"), path.join(folder, "link"), "junction");
      const walker = new FolderWalker(process.platform);
      const counted: string[] = [];
      const countOnce = (entry: WalkedEntry): boolean => counted.push(entry.path) > 0;

      const size = await walker.countAsync(folder, mode, uncancelled, null, countOnce, Number.POSITIVE_INFINITY);
      const walk = await walker.walkAsync(folder, mode, uncancelled);

      assert.ok(!Object.isNull(walk));
      assert.deepEqual(counted.sort(), walk.entries.map(u => u.path).sort());
      assert.equal(size, walk.entries.reduce((sum, u) => sum + u.size, 0));
    });

  it("leaves out the files it isn't to count, and those outside the paths, a file where a path has a folder too", async t => {
    const folder = await WalkedFolder.createAsync(t, "a.txt", "src/one.ts", "src/deep/two.ts", "src/deep/other.ts", "file");
    const walker = new FolderWalker(process.platform);
    const isNotOne = (entry: WalkedEntry): boolean => entry.path !== "src/one.ts";

    const all = await walker.countAsync(folder, CaptureMode.EveryFile, uncancelled, null, isNotOne, Number.POSITIVE_INFINITY);
    const some = await walker.countAsync(folder, CaptureMode.EveryFile, uncancelled, ["src/one.ts", "src/deep/two.ts", "file/inner", "gone"], countsAll, Number.POSITIVE_INFINITY);

    assert.equal(all, ["a.txt", "src/deep/two.ts", "src/deep/other.ts", "file"].join("").length);
    assert.equal(some, ["src/one.ts", "src/deep/two.ts"].join("").length);
  });

  it("ends once the size is over the limit, having met a few large files that lie deepest and last among very many small ones", async t => {
    const small = Array.from({ length: 3000 }, (_, index) => `clone/part-${index % 30}/file-${index}.ts`);
    const large = Array.from({ length: 300 }, (_, index) => `zz/a/b/large-${index}.bin`);
    const folder = await WalkedFolder.createAsync(t, ...small, ...large);
    await Promise.all(large.map(u => truncate(path.join(folder, u), 1_000_000)));
    const counted: string[] = [];
    const countOnce = (entry: WalkedEntry): boolean => counted.push(entry.path) > 0;

    const size = await new FolderWalker(process.platform).countAsync(folder, CaptureMode.EveryFile, uncancelled, null, countOnce, 50_000_000);

    assert.equal(size > 50_000_000 && size < 70_000_000, true, String(size));
    assert.equal(counted.length < 2000, true, String(counted.length));
  });

  it("goes on at exactly the limit", async t => {
    const folder = await WalkedFolder.createAsync(t, "a", "sub/b");

    assert.equal(await new FolderWalker(process.platform).countAsync(folder, CaptureMode.EveryFile, uncancelled, null, countsAll, 1), 1 + "sub/b".length);
  });

  it("counts nothing of the app's own databases, which no capture reads", async t => {
    const folder = await WalkedFolder.createAsync(t, "modules/checkpoints/a.txt", "modules/other/other.sqlite", "modules/other/b.txt");
    const databases = new AppDatabases(path.join(folder, "modules", "checkpoints"));
    const walker = new FolderWalker(process.platform, new FolderLimit(), databases);
    const counted: string[] = [];
    const countOnce = (entry: WalkedEntry): boolean => counted.push(entry.path) > 0;

    await walker.countAsync(folder, CaptureMode.EveryFile, uncancelled, null, countOnce, Number.POSITIVE_INFINITY);
    const walk = await walker.walkAsync(folder, CaptureMode.EveryFile, uncancelled);

    assert.deepEqual(counted.sort(), walk?.entries.map(u => u.path).sort());
    assert.equal(counted.includes("modules/other/b.txt"), true);
  });

  it("counts nothing in a folder that is gone, and stops with its signal's reason", async t => {
    const folder = await WalkedFolder.createAsync(t, "a.txt", "b.txt");
    const walker = new FolderWalker(process.platform);
    const cancel = new AbortController();
    const reason = new Error("cancelled while it counts");
    const cancelAtFirst = (): boolean => {
      cancel.abort(reason);
      return true;
    };

    assert.equal(await walker.countAsync(path.join(folder, "gone"), CaptureMode.EveryFile, uncancelled, null, countsAll, 1), 0);
    await assert.rejects(walker.countAsync(folder, CaptureMode.EveryFile, cancel.signal, null, cancelAtFirst, Number.POSITIVE_INFINITY), (error: unknown) => error === reason);
  });
});
