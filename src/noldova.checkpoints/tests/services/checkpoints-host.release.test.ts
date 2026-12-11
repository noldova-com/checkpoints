/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureRequest, FolderReference, ListRequest, ReleaseFolderRequest } from "@noldova/checkpoints.protocol";

import type { CheckpointsHost } from "../../src/services/checkpoints-host.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";
import { WatchFixture } from "../fixtures/watch.fixture.ts";

const IDLE: number = 1_800_000;

class Released {
  public readonly harness: CheckpointsHarness;
  public readonly service: CheckpointsHost;
  public readonly watch: WatchFixture;

  private constructor(harness: CheckpointsHarness, service: CheckpointsHost, watch: WatchFixture) {
    this.harness = harness;
    this.service = service;
    this.watch = watch;
  }

  public static async startAsync(t: TestContext): Promise<Released> {
    const harness = await CheckpointsHarness.startAsync(t);
    const watch = new WatchFixture();
    return new Released(harness, await harness.createServiceAsync(ServiceSeams.system.withWatch(watch.open)), watch);
  }

  public async captureAsync(): Promise<void> {
    const result = await this.service.captureAsync(new CaptureRequest(this.harness.reference, null, null, null));
    assert.ok(!Object.isNull(result.checkpoint));
  }

  public async releaseAsync(): Promise<void> {
    await this.service.releaseFolderAsync(new ReleaseFolderRequest(this.harness.reference));
  }

  public closes(): readonly number[] {
    return this.watch.handles.map(t => t.closed);
  }

  // Runs a call in the folder's turn: the turn runs its calls in order, and a timer that fires queues its close at once, so
  // the close has ended when this call returns.
  public async afterFolderTurnAsync(): Promise<void> {
    await this.service.listAsync(new ListRequest(this.harness.reference));
  }
}

describe("CheckpointsHost's release", { concurrency: true }, () => {
  it("ends the folder's watch and keeps its checkpoints, and the next whole capture starts a new watch", async t => {
    const released = await Released.startAsync(t);
    await released.harness.writeAsync("a.txt", "alpha");
    await released.captureAsync();

    await released.releaseAsync();
    const afterRelease = released.closes();
    const listed = (await released.service.listAsync(new ListRequest(released.harness.reference))).checkpoints.length;
    await released.captureAsync();

    assert.deepEqual([afterRelease, listed, released.closes()], [[1], 1, [1, 0]]);
  });

  it("lets go of a folder it runs nothing for, and of the same folder twice, without a Git command", async t => {
    const released = await Released.startAsync(t);
    const start = released.harness.context.requests.length;

    await released.service.releaseFolderAsync(new ReleaseFolderRequest(new FolderReference("other", released.harness.folder)));
    await released.releaseAsync();
    await released.releaseAsync();

    assert.deepEqual([released.harness.commandsSince(start), released.closes()], [[], []]);
  });

  it("stops the folder's Git readers, so none is left running after it", async t => {
    const released = await Released.startAsync(t);
    await released.harness.writeAsync("a.txt", "alpha");
    await released.captureAsync();
    await released.service.listAsync(new ListRequest(released.harness.reference));
    assert.ok(released.harness.context.running.length > 0, "a reader runs after the list");

    await released.releaseAsync();

    assert.deepEqual(released.harness.context.running, []);
  });

  it("closes a watch no capture or compare has used for 30 minutes, and keeps one a capture used since", async t => {
    const released = await Released.startAsync(t);
    await released.harness.writeAsync("a.txt", "alpha");
    await released.captureAsync();

    released.harness.clock.tick(IDLE - 60_000);
    await released.captureAsync();
    released.harness.clock.tick(IDLE - 60_000);
    await released.afterFolderTurnAsync();
    const kept = released.closes();
    released.harness.clock.tick(60_000);
    await released.afterFolderTurnAsync();
    const closed = released.closes();
    await released.captureAsync();

    assert.deepEqual([kept, closed, released.closes()], [[0], [1], [1, 0]]);
  });

  it("cancels each idle timer as the module stops, which closes every watch itself", async t => {
    const released = await Released.startAsync(t);
    await released.harness.writeAsync("a.txt", "alpha");
    await released.captureAsync();
    const armed = released.harness.clock.pending.includes(IDLE);

    await released.service.stopAsync();
    const disarmed = !released.harness.clock.pending.includes(IDLE);
    released.harness.clock.tick(IDLE);

    assert.deepEqual([armed, disarmed, released.closes()], [true, true, [1]]);
  });

  it("drops an idle close the module's stop overtakes, as the stop closes the watch itself", async t => {
    const released = await Released.startAsync(t);
    await released.harness.writeAsync("a.txt", "alpha");
    await released.captureAsync();

    released.harness.clock.tick(IDLE);
    await released.service.stopAsync();

    assert.deepEqual([released.closes(), CheckpointsContext.messagesOf(released.harness.context.log).filter(u => u.includes("didn't close"))], [[1], []]);
  });
});
