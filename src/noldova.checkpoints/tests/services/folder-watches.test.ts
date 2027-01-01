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
import { CaptureMode } from "@noldova/checkpoints.protocol";
import { ProcessExit } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";

import { FolderStore } from "../../src/models/folder-store.ts";
import type { StoreWatchOpener } from "../../src/models/watch-opener.ts";
import { WatchedChanges } from "../../src/models/watched-changes.ts";
import { Resources } from "../../src/resources.ts";
import { FolderWatches } from "../../src/services/folder-watches.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { DaemonOpener } from "../fixtures/fsmonitor-watch.fixture.ts";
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
    const watches = new FolderWatches(null, new FakeModuleLog(), new ManualClock(), () => undefined);

    assert.equal(await watches.beginAsync(store, "/folder", true, Resources.neverCancelled), null);
    assert.equal(await watches.changesOfAsync(store, "/folder"), null);
  });

  it("watches no folder the opener doesn't, and logs why when it fails", async () => {
    const log = new FakeModuleLog();
    const failing = new FolderWatches(async () => await Promise.reject(new Error("no inotify")), log, new ManualClock(), () => undefined);
    const declining = new FolderWatches(async () => await Promise.resolve(null), log, new ManualClock(), () => undefined);

    assert.deepEqual([await failing.beginAsync(store, "/folder", true, Resources.neverCancelled), await declining.beginAsync(store, "/folder", true, Resources.neverCancelled)], [null, null]);
    assert.deepEqual(CheckpointsContext.messagesOf(log), ["The watch of the folder a didn't start, so compares walk it: no inotify"]);
  });

  it("starts a watch at a whole capture and keeps it for the captures after, and a capture of given paths starts none", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), new ManualClock(), () => undefined);

    assert.equal(await watches.beginAsync(store, "/folder", false, Resources.neverCancelled), null);
    const first = await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    first?.keep("c1", true, CaptureMode.EveryFile);
    opener.note("a.txt");
    const partial = await watches.beginAsync(store, "/folder", false, Resources.neverCancelled);
    partial?.keep("c2", false, CaptureMode.EveryFile);
    const whole = await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    whole?.end();

    assert.ok(!Object.isNull(first));
    assert.deepEqual([partial, whole], [first, first]);
    assert.equal(opener.handles.length, 1);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", ["a.txt"]));
  });

  it("takes what the system holds for the watch before a capture's walk begins and before a compare reads its changes", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), new ManualClock(), () => undefined);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);
    opener.handles[0]?.held.push("a.txt");

    const changes = await watches.changesOfAsync(store, "/folder");
    opener.handles[0]?.held.push("b.txt");
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c2", true, CaptureMode.EveryFile);

    assert.deepEqual(changes, new WatchedChanges("c1", ["a.txt"]));
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("starts the watch again at the next whole capture once it has ended, or when the store's folder is another", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), new ManualClock(), () => undefined);

    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);
    opener.lose("Git's fsmonitor daemon exited.");
    assert.equal(await watches.beginAsync(store, "/folder", false, Resources.neverCancelled), null);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c2", true, CaptureMode.EveryFile);
    (await watches.beginAsync(store, "/moved", true, Resources.neverCancelled))?.keep("c3", true, CaptureMode.EveryFile);

    assert.deepEqual(opener.handles.map(u => u.closed), [1, 1, 0]);
    assert.deepEqual([await watches.changesOfAsync(store, "/folder"), await watches.changesOfAsync(store, "/moved")], [null, new WatchedChanges("c3", [])]);
  });

  it("starts the watch again within the whole capture that finds it ended as it asks what changed, once the old one has closed, and logs why", async () => {
    const opener = new Opener();
    const log = new FakeModuleLog();
    const watches = new FolderWatches(opener.open, log, new ManualClock(), () => undefined);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);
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

    const beginning = watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    await setImmediate();
    const openedBeforeClose = opener.handles.length;
    closed.resolve();
    const second = await beginning;
    second?.keep("c2", true, CaptureMode.EveryFile);

    assert.deepEqual([openedBeforeClose, opener.handles.length, first.closed, second?.isLive], [1, 2, 1, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
    assert.deepEqual(CheckpointsContext.messagesOf(log), ["The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon exited."]);
  });

  it("logs why the watch before didn't close as it ended, with the store, and starts the new one", async () => {
    const log = new FakeModuleLog();
    // The first daemon answers its start and the first capture, then not.
    const opener = new DaemonOpener(["link\0folder", null], [2]);
    const watches = new FolderWatches(opener.open, log, new ManualClock(), () => undefined);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);

    const second = await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    second?.keep("c2", true, CaptureMode.EveryFile);
    const [ended, notClosed] = CheckpointsContext.messagesOf(log);

    assert.equal(ended, "The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon didn't answer within 5 s, " +
      "or answered in a shape the watch can't read.");
    assert.match(notClosed ?? "", /^The watch of the folder a didn't close cleanly: .*null bytes/);
    assert.deepEqual([opener.daemons.length, opener.daemons[0]?.stops, second?.isLive], [2, 1, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("logs why the watch whose daemon exited didn't close, at the next whole capture, and starts the new one", async () => {
    const log = new FakeModuleLog();
    const opener = new DaemonOpener(["link\0folder", null]);
    const watches = new FolderWatches(opener.open, log, new ManualClock(), () => undefined);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);

    opener.daemons[0]?.exit(new ProcessExit(1, null));
    await setImmediate();
    const second = await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    second?.keep("c2", true, CaptureMode.EveryFile);
    const [ended, notClosed] = CheckpointsContext.messagesOf(log);

    assert.equal(ended, "The watch of the folder a ended, so this capture walks it and starts the watch again: Git's fsmonitor daemon exited.");
    assert.match(notClosed ?? "", /^The watch of the folder a didn't close cleanly: .*null bytes/);
    assert.deepEqual([opener.daemons.length, second?.isLive], [2, true]);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("keeps the watch, opening no other, when changes may have been missed, and knows none until the next whole capture", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), new ManualClock(), () => undefined);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);

    opener.note(null);
    const missed = await watches.changesOfAsync(store, "/folder");
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c2", true, CaptureMode.EveryFile);

    assert.equal(missed, null);
    assert.equal(opener.handles.length, 1);
    assert.equal(opener.handles[0]?.closed, 0);
    assert.deepEqual(await watches.changesOfAsync(store, "/folder"), new WatchedChanges("c2", []));
  });

  it("closes a store's watch when the store goes, and every watch when the module stops", async () => {
    const opener = new Opener();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), new ManualClock(), () => undefined);
    const other = new FolderStore("/module", "b");
    await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    await watches.beginAsync(other, "/other", true, Resources.neverCancelled);
    await watches.beginAsync(new FolderStore("/module", "c"), "/third", true, Resources.neverCancelled);

    await watches.closeAsync(store);
    await watches.closeAsync(store);
    const afterClose = opener.handles.map(u => u.closed);
    await watches.closeAllAsync();

    assert.deepEqual(afterClose, [1, 0, 0]);
    assert.deepEqual(opener.handles.map(u => u.closed), [1, 1, 1]);
    assert.deepEqual([await watches.changesOfAsync(store, "/folder"), await watches.changesOfAsync(other, "/other")], [null, null]);
  });

  it("logs why each watch didn't close, with its store, when the store goes and when the module stops", async () => {
    const log = new FakeModuleLog();
    const opener = new DaemonOpener(["link\0a", "link\0b", null]);
    const watches = new FolderWatches(opener.open, log, new ManualClock(), () => undefined);
    await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    await watches.beginAsync(new FolderStore("/module", "b"), "/other", true, Resources.neverCancelled);
    await watches.beginAsync(new FolderStore("/module", "c"), "/third", true, Resources.neverCancelled);

    await watches.closeAsync(store);
    const afterClose = CheckpointsContext.messagesOf(log).length;
    await watches.closeAllAsync();
    const messages = CheckpointsContext.messagesOf(log);

    assert.deepEqual([afterClose, messages.length, opener.daemons.map(u => u.stops)], [1, 2, [1, 1, 1]]);
    assert.match(messages[0] ?? "", /^The watch of the folder a didn't close cleanly: .*null bytes/);
    assert.match(messages[1] ?? "", /^The watch of the folder b didn't close cleanly: .*null bytes/);
  });

  it("tells of a watch no capture or compare has used for 30 minutes, and closes it then, but not one used since", async () => {
    const opener = new Opener();
    const clock = new ManualClock();
    const idle: string[] = [];
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), clock, t => idle.push(t.identity));
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);

    clock.tick(1_200_000);
    await watches.changesOfAsync(store, "/folder");
    clock.tick(1_200_000);
    const toldEarly = [...idle];
    await watches.closeIdleAsync(store);
    const closedEarly = opener.handles[0]?.closed;
    clock.tick(600_000);
    await watches.closeIdleAsync(store);

    assert.deepEqual([toldEarly, closedEarly, idle, opener.handles[0]?.closed], [[], 0, ["a"], 1]);
    assert.equal(await watches.changesOfAsync(store, "/folder"), null);
  });

  it("keeps a watch a use reached between its idle timer and its close, and arms no timer for a folder it doesn't watch", async () => {
    const opener = new Opener();
    const clock = new ManualClock();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), clock, () => undefined);
    assert.equal(await watches.beginAsync(store, "/folder", false, Resources.neverCancelled), null);
    const unarmed = clock.pending.length;
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c1", true, CaptureMode.EveryFile);

    clock.tick(1_800_000);
    (await watches.beginAsync(store, "/folder", true, Resources.neverCancelled))?.keep("c2", true, CaptureMode.EveryFile);
    await watches.closeIdleAsync(store);

    assert.deepEqual([unarmed, opener.handles.map(u => u.closed), clock.pending], [0, [0], [1_800_000]]);
  });

  it("cancels a watch's idle timer as it closes with its store or with the module", async () => {
    const opener = new Opener();
    const clock = new ManualClock();
    const watches = new FolderWatches(opener.open, new FakeModuleLog(), clock, () => undefined);
    await watches.beginAsync(store, "/folder", true, Resources.neverCancelled);
    await watches.beginAsync(new FolderStore("/module", "b"), "/other", true, Resources.neverCancelled);

    await watches.closeAsync(store);
    const afterClose = clock.pending.length;
    await watches.closeIdleAsync(store);
    await watches.closeAllAsync();

    assert.deepEqual([afterClose, clock.pending, opener.handles.map(u => u.closed)], [1, [], [1, 1]]);
  });
});
