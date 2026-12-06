/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import { ProcessExit } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";

import { FolderStore } from "../../src/models/folder-store.ts";
import { FsmonitorAnswer } from "../../src/models/fsmonitor-answer.ts";
import type { StoreWatchOpener } from "../../src/models/watch-opener.ts";
import { WatchedChanges } from "../../src/models/watched-changes.ts";
import { FolderWatches } from "../../src/services/folder-watches.ts";
import { FsmonitorEndpoint } from "../../src/services/fsmonitor-endpoint.ts";
import { FsmonitorWatch } from "../../src/services/fsmonitor-watch.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { Daemon } from "../fixtures/daemon.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";
import { CountedHandle } from "../fixtures/watch.fixture.ts";

// An opener that watches each folder with a handle it keeps, and lets a test bring a change or end the latest watch.
class Opener {
  public readonly handles: CountedHandle[] = [];
  public lose: (reason: string) => void = () => undefined;
  public note: (path: string | null) => void = () => undefined;

  public readonly open: StoreWatchOpener = async (_store, _folder, note, lose) => {
    this.note = note;
    this.lose = lose;
    const handle = new CountedHandle(note);
    this.handles.push(handle);
    return handle;
  };
}

const store = new FolderStore("/module", "a");

describe("FolderWatches", { concurrency: true }, () => {
  it("watches no folder without an opener", async () => {
    const watches = new FolderWatches(null, new FakeModuleLog());

    assert.equal(await watches.beginAsync(store, "/folder", true), null);
    assert.equal(await watches.changesOfAsync(store, "/folder"), null);
  });

  it("watches no folder the opener doesn't, and logs why when it fails", async () => {
    const log = new FakeModuleLog();
    const failing = new FolderWatches(async () => await Promise.reject(new Error("no inotify")), log);
    const declining = new FolderWatches(async () => await Promise.resolve(null), log);

    assert.deepEqual([await failing.beginAsync(store, "/folder", true), await declining.beginAsync(store, "/folder", true)], [null, null]);
    assert.deepEqual(CheckpointsContext.messagesOf(log), ["The watch of the folder a didn't start, so compares walk it: no inotify"]);
  });

  it("starts a watch at a whole capture and keeps it for the captures after, and a capture of given paths starts none", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog());

    assert.equal(await watches.beginAsync(store, "/folder", false), null);
    const first = await watches.beginAsync(store, "/folder", true);
    first?.keep("c1", true);
    opener.note("a.txt");
    const partial = await watches.beginAsync(store, "/folder", false);
    partial?.keep("c2", false);
    const whole = await watches.beginAsync(store, "/folder", true);
    whole?.end();

    assert.ok(!Object.isNull(first));
    assert.deepEqual([partial, whole], [first, first]);
    assert.equal(opener.handles.length, 1);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", ["a.txt"]));
  });

  it("takes what the system holds for the watch before a capture's walk begins and before a compare reads its changes", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog());
    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);
    opener.handles[0]?.held.push("a.txt");

    const changes = await watches.changesOfAsync(store, "/folder");
    opener.handles[0]?.held.push("b.txt");
    (await watches.beginAsync(store, "/folder", true))?.keep("c2", true);

    assert.deepEqual(changes, new WatchedChanges("c1", ["a.txt"]));
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("starts the watch again at the next whole capture once it has ended, or when the store's folder is another", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog());

    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);
    opener.lose("Git's fsmonitor daemon exited.");
    assert.equal(await watches.beginAsync(store, "/folder", false), null);
    (await watches.beginAsync(store, "/folder", true))?.keep("c2", true);
    (await watches.beginAsync(store, "/moved", true))?.keep("c3", true);

    assert.deepEqual(opener.handles.map(u => u.closed), [1, 1, 0]);
    assert.deepEqual([await watches.changesOfAsync(store, "/folder"), await watches.changesOfAsync(store, "/moved")], [null, new WatchedChanges("c3", [])]);
  });

  it("starts the watch again within the whole capture that finds it ended as it asks what changed, once the old one has closed, and logs why", async () => {
    const opener = new Opener();
    const log = new FakeModuleLog();
    const watches = new FolderWatches(opener.open, log);
    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);
    const first = opener.handles[0];
    assert.ok(first);
    const lose = opener.lose;
    const closed = Promise.withResolvers<void>();
    first.flushAsync = async () => {
      lose("Git's fsmonitor daemon exited.");
      await Promise.resolve();
    };
    first.close = async () => {
      first.closed++;
      await closed.promise;
    };

    const beginning = watches.beginAsync(store, "/folder", true);
    await setImmediate();
    const openedBeforeClose = opener.handles.length;
    closed.resolve();
    const second = await beginning;
    second?.keep("c2", true);

    assert.deepEqual([openedBeforeClose, opener.handles.length, first.closed, second?.isLive], [1, 2, 1, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
    assert.deepEqual(CheckpointsContext.messagesOf(log), ["The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon exited."]);
  });

  it("logs why the watch before didn't close as it ended, with the store, and starts the new one", async () => {
    const log = new FakeModuleLog();
    const daemons: Daemon[] = [];
    const linkFolders: (string | null)[] = ["link\0folder", null];
    const watches = new FolderWatches(async (_store, _folder, note, lose) => {
      // The first daemon answers its start and the first capture, then not; the second answers each time it's asked.
      const daemon = new Daemon(new FsmonitorAnswer("t1", []), new FsmonitorAnswer("t2", []), ...daemons.length === 0 ? [] : [new FsmonitorAnswer("t3", [])]);
      daemons.push(daemon);
      return await FsmonitorWatch.openAsync(daemon.start, new FsmonitorEndpoint("endpoint", linkFolders.shift() ?? null), daemon.query, note, lose,
        new ManualClock(), 0);
    }, log);
    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);

    const second = await watches.beginAsync(store, "/folder", true);
    second?.keep("c2", true);
    const [ended, notClosed] = CheckpointsContext.messagesOf(log);

    assert.equal(ended, "The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon didn't answer within 5 s, " +
      "or answered in a shape the watch can't read.");
    assert.match(notClosed ?? "", /^The watch of the folder a didn't close cleanly, and a new watch starts: .*null bytes/);
    assert.deepEqual([daemons.length, daemons[0]?.stops, second?.isLive], [2, 1, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("logs why the watch whose daemon exited didn't close, at the next whole capture, and starts the new one", async () => {
    const log = new FakeModuleLog();
    const daemons: Daemon[] = [];
    const linkFolders: (string | null)[] = ["link\0folder", null];
    const watches = new FolderWatches(async (_store, _folder, note, lose) => {
      const daemon = new Daemon(new FsmonitorAnswer("t1", []), new FsmonitorAnswer("t2", []), new FsmonitorAnswer("t3", []));
      daemons.push(daemon);
      return await FsmonitorWatch.openAsync(daemon.start, new FsmonitorEndpoint("endpoint", linkFolders.shift() ?? null), daemon.query, note, lose,
        new ManualClock(), 0);
    }, log);
    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);

    daemons[0]?.exit(new ProcessExit(1, null));
    await setImmediate();
    const second = await watches.beginAsync(store, "/folder", true);
    second?.keep("c2", true);
    const [ended, notClosed] = CheckpointsContext.messagesOf(log);

    assert.equal(ended, "The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon exited.");
    assert.match(notClosed ?? "", /^The watch of the folder a didn't close cleanly, and a new watch starts: .*null bytes/);
    assert.deepEqual([daemons.length, second?.isLive], [2, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("keeps the watch, opening no other, when changes may have been missed, and knows none until the next whole capture", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog());
    (await watches.beginAsync(store, "/folder", true))?.keep("c1", true);

    opener.note(null);
    const missed = await watches.changesOfAsync(store, "/folder");
    (await watches.beginAsync(store, "/folder", true))?.keep("c2", true);

    assert.equal(missed, null);
    assert.equal(opener.handles.length, 1);
    assert.equal(opener.handles[0]?.closed, 0);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("closes a store's watch when the store goes, and every watch when the module stops", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog());
    const other = new FolderStore("/module", "b");
    await watches.beginAsync(store, "/folder", true);
    await watches.beginAsync(other, "/other", true);
    await watches.beginAsync(new FolderStore("/module", "c"), "/third", true);

    watches.close(store);
    watches.close(store);
    const afterClose = opener.handles.map(u => u.closed);
    watches.closeAll();

    assert.deepEqual(afterClose, [1, 0, 0]);
    assert.deepEqual(opener.handles.map(u => u.closed), [1, 1, 1]);
    assert.deepEqual([await watches.changesOfAsync(store, "/folder"), await watches.changesOfAsync(other, "/other")], [null, null]);
  });
});
