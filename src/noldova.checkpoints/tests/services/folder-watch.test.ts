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

  it("forgets its base and what changed at a change with no path, staying live, until a whole capture names a base again", () => {
    const watch = new FolderWatch("/folder");
    const handle = new CountedHandle();
    watch.attach(handle);
    watch.begin();
    watch.keep("c1", true);
    watch.note("a.txt");

    watch.note(null);
    const forgotten = watch.changes();
    watch.begin();
    watch.keep("c2", false);
    const afterPartial = watch.changes();
    watch.begin();
    watch.note("b.txt");
    watch.keep("c3", true);

    assert.deepEqual([forgotten, afterPartial], [null, null]);
    assert.deepEqual(watch.changes(), new WatchedChanges("c3", ["b.txt"]));
    assert.equal(watch.isLive, true);
    assert.equal(handle.closed, 0);
  });

  it("takes no base from a whole capture whose walk a change with no path came during", () => {
    const watch = new FolderWatch("/folder");
    watch.begin();
    watch.keep("c1", true);

    watch.begin();
    watch.note(null);
    watch.note("a.txt");
    watch.keep("c2", true);
    const missed = watch.changes();
    watch.begin();
    watch.keep("c3", true);

    assert.equal(missed, null);
    assert.deepEqual(watch.changes(), new WatchedChanges("c3", []));
  });

  it("forgets its base and what changed at a change to an ignore file or to a repository's .git itself, staying live, until a whole capture names a base again", () => {
    for (const change of [".gitignore", "src/.gitignore", ".git", "vendor/lib/.git"]) {
      const watch = new FolderWatch("/folder");
      const handle = new CountedHandle();
      watch.attach(handle);
      watch.begin();
      watch.keep("c1", true);

      watch.note(change);
      const forgotten = watch.changes();
      watch.note("a.txt");
      watch.begin();
      watch.keep("c2", true);

      assert.deepEqual([forgotten, watch.isLive, handle.closed, watch.changes()], [null, true, 0, new WatchedChanges("c2", [])]);
    }
  });

  it("ends with why at a failure, closing its handle once, keeps the first reason, and notes nothing after", () => {
    const watch = new FolderWatch("/folder");
    const handle = new CountedHandle();
    watch.attach(handle);
    watch.begin();
    watch.keep("c1", true);

    watch.fail("first");
    watch.fail("second");
    watch.note("a.txt");
    watch.begin();
    watch.keep("c2", true);

    assert.deepEqual([watch.isLive, watch.endReason, watch.changes(), handle.closed], [false, "first", null, 1]);
  });

  it("is closed once its handle has closed, even when closing it fails", async () => {
    const failing = new FolderWatch("/folder");
    const handle = new CountedHandle();
    handle.close = async () => {
      handle.closed++;
      await Promise.reject(new Error("the daemon is gone"));
    };
    failing.attach(handle);

    failing.fail("Git's fsmonitor daemon exited.");
    await failing.closedAsync();

    assert.equal(handle.closed, 1);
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
