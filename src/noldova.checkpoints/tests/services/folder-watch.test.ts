/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { WatchedChanges } from "../../src/models/watched-changes.ts";
import { FolderWatch } from "../../src/services/folder-watch.ts";
import { CountedHandle } from "../fixtures/watch.fixture.ts";

describe("FolderWatch", { concurrency: true }, () => {
  it("knows no changes until a whole capture names its base, then only what changed since that capture's walk began", () => {
    const watch = new FolderWatch("/folder");
    watch.note("before.txt");
    assert.equal(watch.changes(), null);

    watch.begin();
    watch.note("during.txt");
    watch.keep("c1", true);
    watch.note("after.txt");

    assert.deepEqual(watch.changes(), new WatchedChanges("c1", ["during.txt", "after.txt"]));
  });

  it("keeps what changed before a capture of given paths or with a turn's start, and takes its checkpoint as the base", () => {
    const watch = new FolderWatch("/folder");
    watch.begin();
    watch.keep("c1", true);
    watch.note("a.txt");

    watch.begin();
    watch.note("b.txt");
    watch.keep("c2", false);

    assert.deepEqual(watch.changes(), new WatchedChanges("c2", ["a.txt", "b.txt"]));
  });

  it("takes no base from a capture of given paths when it had none", () => {
    const watch = new FolderWatch("/folder");
    watch.begin();
    watch.keep("c1", false);

    assert.equal(watch.changes(), null);
  });

  it("keeps the base and what changed when a capture ends without a checkpoint", () => {
    const watch = new FolderWatch("/folder");
    watch.begin();
    watch.keep("c1", true);
    watch.begin();
    watch.note("a.txt");
    watch.end();
    assert.deepEqual(watch.changes(), new WatchedChanges("c1", ["a.txt"]));

    watch.keep("c2", true);

    assert.deepEqual(watch.changes(), new WatchedChanges("c2", []));
    watch.note("b.txt");
    assert.deepEqual(watch.changes(), new WatchedChanges("c2", ["b.txt"]));
  });

  it("ends, closing its handle, at a change with no path, to an ignore file or to a repository's .git itself, and takes no base after", () => {
    for (const change of [null, ".gitignore", "src/.gitignore", ".git", "vendor/lib/.git"]) {
      const watch = new FolderWatch("/folder");
      const handle = new CountedHandle();
      watch.attach(handle);
      watch.begin();
      watch.keep("c1", true);

      watch.note(change);
      watch.note("a.txt");
      watch.begin();
      watch.keep("c2", true);

      assert.equal(watch.isLive, false);
      assert.equal(watch.changes(), null);
      assert.equal(handle.closed, 1);
    }
  });

  it("takes what its handle holds when flushed, and nothing once it has ended", async () => {
    const watch = new FolderWatch("/folder");
    const handle = new CountedHandle(u => watch.note(u));
    watch.attach(handle);
    handle.held.push("held.txt");
    watch.begin();
    watch.keep("c1", true);

    await watch.flushAsync();
    const changes = watch.changes();
    watch.lose();
    await watch.flushAsync();

    assert.deepEqual(changes, new WatchedChanges("c1", ["held.txt"]));
    assert.equal(watch.changes(), null);
  });

  it("closes a handle attached once it has ended", () => {
    const watch = new FolderWatch("/folder");
    watch.lose();
    const handle = new CountedHandle();

    watch.attach(handle);

    assert.equal(handle.closed, 1);
  });

  it("leaves out a change inside a repository's .git", () => {
    const watch = new FolderWatch("/folder");
    watch.begin();
    watch.keep("c1", true);

    watch.note(".git/index");
    watch.note("vendor/lib/.git/HEAD");
    watch.note("src/.gitkeep");

    assert.deepEqual(watch.changes(), new WatchedChanges("c1", ["src/.gitkeep"]));
  });
});
