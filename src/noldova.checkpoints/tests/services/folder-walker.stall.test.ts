/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import { CaptureMode } from "@noldova/checkpoints.protocol";

import { FolderWalkStalledException } from "../../src/api/index.ts";
import { Resources } from "../../src/resources.ts";
import { FolderLimit } from "../../src/services/folder-limit.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { ListingMoment } from "../fixtures/listing-moment.fixture.ts";
import { ListingFixture } from "../fixtures/listing.fixture.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";
import { WalkedFolder } from "../fixtures/walked-folder.fixture.ts";

describe("FolderWalker's idle limit", () => {
  it("fails with the folder and the limit when an entry never answers, once the whole limit has passed", async t => {
    const folder = await WalkedFolder.createAsync(t, "a.txt", "held/b.txt");
    const clock = new ManualClock();
    const { promise: reached, resolve: reach } = Promise.withResolvers<void>();
    ListingFixture.beforeListing(t, new ListingMoment(() => path.join(folder, "held"), async () => {
      reach();
      await new Promise<never>(() => undefined);
    }));

    const walking = new FolderWalker(process.platform, new FolderLimit(clock)).walkAsync(folder, CaptureMode.EveryFile, new AbortController().signal);
    await reached;
    const pending = clock.pending;
    clock.tick(Resources.walkIdleMilliseconds);

    await assert.rejects(walking, (error: unknown) => error instanceof FolderWalkStalledException && error.folder === folder &&
      error.milliseconds === Resources.walkIdleMilliseconds && error.message === `Reading ${folder} stopped: no file or folder in it answered within 60000 ms.`);
    assert.deepEqual(pending, [Resources.walkIdleMilliseconds]);
  });

  it("starts the limit again at each entry, so a walk slower in all than the limit ends", async t => {
    const folder = await WalkedFolder.createAsync(t, "one/a.txt", "two/b.txt", "three/c.txt");
    const clock = new ManualClock();
    ListingFixture.beforeListing(t, ...["one", "two", "three"].map(name => new ListingMoment(() => path.join(folder, name), async () => {
      clock.tick(Resources.walkIdleMilliseconds * 2 / 3);
      await Promise.resolve();
    })));

    const result = await new FolderWalker(process.platform, new FolderLimit(clock)).walkAsync(folder, CaptureMode.EveryFile, new AbortController().signal);

    assert.deepEqual(result?.entries.map(u => u.path).sort(), ["one/a.txt", "three/c.txt", "two/b.txt"]);
    assert.deepEqual(clock.pending, []);
  });

  it("fails with the signal's reason, and leaves no limit running, when its signal has already aborted, which its limit couldn't end", async t => {
    const folder = await WalkedFolder.createAsync(t);
    const clock = new ManualClock();
    const cancel = new AbortController();
    const reason = new Error("cancelled while waiting for the folder's queue");
    cancel.abort(reason);

    await assert.rejects(new FolderWalker(process.platform, new FolderLimit(clock)).walkAsync(folder, CaptureMode.EveryFile, cancel.signal), (error: unknown) => error === reason);
    assert.deepEqual(clock.pending, []);
  });
});
