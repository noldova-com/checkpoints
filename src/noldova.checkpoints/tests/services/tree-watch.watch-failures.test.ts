/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import fs, { type FSWatcher, type PathLike, type WatchListener, type WatchOptionsWithStringEncoding } from "node:fs";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";

import { TreeWatch } from "../../src/services/tree-watch.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";

interface Opened {
  readonly closed: Promise<void>;
  readonly listener: WatchListener<string>;
  readonly watcher: FSWatcher;
}

// Every fs.watch the tree opens, with the listener it gave, so a test can bring a change or an error the system rarely
// gives; a folder named in refusals fails to be watched with that error.
class Watches {
  public readonly folder: string;
  public readonly lost: number[] = [];
  public readonly noted: (string | null)[] = [];
  public readonly opened: Map<string, Opened> = new Map();
  public readonly refusals: Map<string, Error> = new Map();

  private constructor(folder: string) {
    this.folder = folder;
  }

  public static async startAsync(t: TestContext, ...folders: readonly string[]): Promise<Watches> {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "tree-watch-")));
    t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
    for (const name of folders)
      await mkdir(path.join(folder, name), { recursive: true });
    const watches = new Watches(folder);
    const watch = fs.watch;
    const watching = t.mock.method(fs, "watch", (target: PathLike, options: WatchOptionsWithStringEncoding, listener: WatchListener<string>): FSWatcher => {
      const name = path.relative(folder, String(target)).replaceAll(path.sep, "/");
      const refusal = watches.refusals.get(name);
      if (!Object.isUndefined(refusal))
        throw refusal;
      const watcher = watch(target, options, () => undefined);
      watches.opened.set(name, { closed: new Promise(resolve => watcher.once("close", () => resolve())), listener, watcher });
      return watcher;
    });
    syncBuiltinESMExports();
    t.after(() => {
      watching.mock.restore();
      syncBuiltinESMExports();
    });
    return watches;
  }

  public async openAsync(t: TestContext, folder: string = this.folder, queueLimit: number = Number.MAX_SAFE_INTEGER): Promise<TreeWatch> {
    const tree = await TreeWatch.openAsync(folder, u => this.noted.push(u), () => this.lost.push(1), Number.MAX_SAFE_INTEGER, queueLimit, 0);
    assert.ok(!Object.isNull(tree));
    t.after(() => tree.close());
    return tree;
  }

  public of(folder: string): Opened {
    const opened = this.opened.get(folder);
    assert.ok(!Object.isUndefined(opened), `${folder} isn't watched`);
    return opened;
  }

  public static failure(code: string): Error {
    return Object.assign(new Error(code), { code });
  }
}

describe("TreeWatch when a watch fails", () => {
  it("doesn't watch when the system has no watches left for a folder, and closes those it opened", async t => {
    const watches = await Watches.startAsync(t, "a/b");
    watches.refusals.set("a/b", Watches.failure("ENOSPC"));

    assert.equal(await TreeWatch.openAsync(watches.folder, () => undefined, () => undefined, 3, Number.MAX_SAFE_INTEGER, 0), null);
    await Promise.all([watches.of("").closed, watches.of("a").closed]);
  });

  it("doesn't watch a folder on a network or FUSE file system, by its statfs type, signed or not, and watches one on a local file system", async t => {
    const watches = await Watches.startAsync(t);
    const nfs = 0x6969;
    const cifsSigned = 0xff534d42 | 0;
    const fuse = 0x65735546;
    const ext4 = 0xef53;

    const refused = await Promise.all([nfs, cifsSigned, fuse].map(async u => await TreeWatch.openAsync(watches.folder, () => undefined, () => undefined, 3, 3, u)));
    const watched = await TreeWatch.openAsync(watches.folder, () => undefined, () => undefined, 3, 3, ext4);
    t.after(() => watched?.close());

    assert.deepEqual(refused, [null, null, null]);
    assert.ok(watched instanceof TreeWatch);
  });

  it("fails to open when a folder can't be watched for another reason", async t => {
    const watches = await Watches.startAsync(t, "a");
    const failure = Watches.failure("EACCES");
    watches.refusals.set("a", failure);

    await assert.rejects(TreeWatch.openAsync(watches.folder, () => undefined, () => undefined, 2, Number.MAX_SAFE_INTEGER, 0), failure);
  });

  it("notes a change with no name, or with a name the system gives whole, as a change it can't place", async t => {
    const watches = await Watches.startAsync(t);
    await watches.openAsync(t);

    watches.of("").listener("change", null);
    watches.of("").listener("change", path.join(watches.folder, "a.txt"));

    assert.deepEqual(watches.noted, [null, null]);
  });

  it("follows no repository's .git that comes", async t => {
    const watches = await Watches.startAsync(t, ".git/objects");
    await watches.openAsync(t);

    watches.of("").listener("rename", ".git");

    assert.deepEqual(watches.noted, [".git"]);
    assert.deepEqual([...watches.opened.keys()], [""]);
  });

  it("ends when a folder's watch fails while the folder is there", async t => {
    const watches = await Watches.startAsync(t, "a");
    await watches.openAsync(t);

    watches.of("a").watcher.emit("error", Watches.failure("EIO"));

    await watches.of("").closed;
    assert.deepEqual(watches.lost, [1]);
  });

  it("lets go of a folder whose watch fails once it has gone, and of the folders under it, and keeps the rest", async t => {
    const watches = await Watches.startAsync(t, "a/b", "ab");
    await watches.openAsync(t);
    await rm(path.join(watches.folder, "a"), { recursive: true, maxRetries: 5 });

    watches.of("a").watcher.emit("error", Watches.failure("EPERM"));
    await Promise.all([watches.of("a").closed, watches.of("a/b").closed]);
    watches.of("ab").listener("change", "c.txt");

    assert.deepEqual(watches.lost, []);
    assert.deepEqual(watches.noted, ["ab/c.txt"]);
  });

  it("lets go of a folder with the folders under it when its name goes", async t => {
    const watches = await Watches.startAsync(t, "a/b", "ab");
    await watches.openAsync(t);
    await rm(path.join(watches.folder, "a"), { recursive: true, maxRetries: 5 });

    watches.of("").listener("rename", "a");

    await Promise.all([watches.of("a").closed, watches.of("a/b").closed]);
    assert.deepEqual(watches.lost, []);
  });

  it("ends when the system has no watches left for a folder that comes", async t => {
    const watches = await Watches.startAsync(t);
    await watches.openAsync(t);
    watches.refusals.set("new", Watches.failure("ENOSPC"));
    await mkdir(path.join(watches.folder, "new"));

    watches.of("").listener("rename", "new");

    await watches.of("").closed;
    assert.deepEqual(watches.lost, [1]);
  });

  it("adds nothing for a folder that comes once the watch is closed", async t => {
    const watches = await Watches.startAsync(t);
    const tree = await watches.openAsync(t);
    await mkdir(path.join(watches.folder, "new"));
    await mkdir(path.join(watches.folder, "next"));
    const { promise: settled, resolve } = Promise.withResolvers<void>();
    ListingFixture.beforeListing(t,
      [() => path.join(watches.folder, "new"), async () => tree.close()],
      [() => path.join(watches.folder, "next"), async () => resolve()]);

    watches.of("").listener("rename", "new");
    watches.of("").listener("rename", "next");
    await settled;

    assert.deepEqual([...watches.opened.keys()], [""]);
  });

  it("ends every tree watch once a turn of the event loop brings half the system's queue of changes, as the queue may have overflowed, and counts afresh each turn", async t => {
    const watches = await Watches.startAsync(t, "a");
    await watches.openAsync(t);
    await watches.openAsync(t, path.join(watches.folder, "a"), 4);
    const closed = [watches.of("").closed, watches.of("a").closed];

    watches.of("a").listener("change", "b.txt");
    watches.of("a").listener("change", "c.txt");
    await Promise.all(closed);
    await setImmediate();
    await watches.openAsync(t, watches.folder, 4);
    watches.of("").listener("change", "d.txt");

    assert.deepEqual(watches.noted, ["b.txt", "d.txt"]);
    assert.deepEqual(watches.lost, [1, 1]);
  });
});
