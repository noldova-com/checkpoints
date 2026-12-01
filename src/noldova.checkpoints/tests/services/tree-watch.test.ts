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

// A tree watch with room for every folder and change, that lets a test wait until it has seen a path.
class Seen {
  public readonly paths: Set<string> = new Set();
  private readonly waiting: Map<string, () => void> = new Map();

  public async seenAsync(path: string): Promise<void> {
    if (this.paths.has(path))
      return;
    await new Promise<void>(resolve => this.waiting.set(path, resolve));
  }

  public see(path: string | null): void {
    if (Object.isNull(path))
      return;
    this.paths.add(path);
    this.waiting.get(path)?.();
    this.waiting.delete(path);
  }
}

async function folderAsync(t: TestContext, ...folders: readonly string[]): Promise<string> {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), "tree-watch-")));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
  for (const name of folders)
    await mkdir(path.join(folder, name), { recursive: true });
  return folder;
}

async function openAsync(t: TestContext, watch: Seen, folder: string, lost: string[]): Promise<TreeWatch> {
  const handle = await TreeWatch.openAsync(folder, u => watch.see(u), () => lost.push(folder), Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, 0);
  assert.ok(!Object.isNull(handle));
  t.after(() => handle.close());
  return handle;
}

const onlyLinux = process.platform === "linux" ? false : "only Linux watches a folder, and macOS's and Windows's watches miss a change made as they start";

describe("TreeWatch", { concurrency: true }, () => {
  it("notes each path that changes in the folder or a folder under it, relative to the folder", { skip: onlyLinux }, async t => {
    const folder = await folderAsync(t, "src/deep");
    const watch = new Seen();
    const lost: string[] = [];
    await openAsync(t, watch, folder, lost);

    await writeFile(path.join(folder, "a.txt"), "a");
    await writeFile(path.join(folder, "src", "deep", "b.txt"), "b");

    await watch.seenAsync("a.txt");
    await watch.seenAsync("src/deep/b.txt");
    assert.deepEqual(lost, []);
  });

  it("watches a folder that comes, with what's in it", { skip: onlyLinux }, async t => {
    const folder = await folderAsync(t);
    const watch = new Seen();
    const lost: string[] = [];
    await openAsync(t, watch, folder, lost);

    await mkdir(path.join(folder, "new"));
    await watch.seenAsync("new");
    // The folder's own watch starts once the watch has seen it come, so a file written before then goes unseen: write
    // until one is, marking each try with a change the watch already sees.
    for (let n = 0; ![...watch.paths].some(u => u.startsWith("new/")); n++) {
      await writeFile(path.join(folder, "new", `${String(n)}.txt`), "n");
      await writeFile(path.join(folder, `try-${String(n)}.txt`), "n");
      await watch.seenAsync(`try-${String(n)}.txt`);
    }

    assert.deepEqual(lost, []);
  });

  it("lets a folder that goes go, and keeps watching the rest", { skip: onlyLinux }, async t => {
    const folder = await folderAsync(t, "gone/deep", "kept");
    const watch = new Seen();
    const lost: string[] = [];
    await openAsync(t, watch, folder, lost);

    await rm(path.join(folder, "gone"), { recursive: true, maxRetries: 5 });
    await watch.seenAsync("gone");
    await writeFile(path.join(folder, "kept", "a.txt"), "a");

    await watch.seenAsync("kept/a.txt");
    assert.deepEqual(lost, []);
  });

  it("doesn't watch when the folder and the folders under it are more than the watches left, leaving out a repository's .git", async t => {
    const folder = await folderAsync(t, "a/b", ".git/objects");

    const refused = await TreeWatch.openAsync(folder, () => undefined, () => undefined, 2, Number.MAX_SAFE_INTEGER, 0);
    const watched = await TreeWatch.openAsync(folder, () => undefined, () => undefined, 3, Number.MAX_SAFE_INTEGER, 0);
    t.after(() => watched?.close());

    assert.equal(refused, null);
    assert.ok(watched instanceof TreeWatch);
  });
});
