/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { describe, it } from "node:test";

import { HousekeepingRecord } from "../../src/models/housekeeping-record.ts";
import { StoreFile } from "../../src/services/store-file.ts";
import { StoreHousekeeping } from "../../src/services/store-housekeeping.ts";
import { CancelFixture } from "../fixtures/cancel.fixture.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { HousekeepingStore } from "../fixtures/housekeeping-store.fixture.ts";

describe("StoreHousekeeping's cancel", () => {
  const plentyAsync = async (): Promise<number> => Number.MAX_SAFE_INTEGER;

  it("stops a pass whose signal aborts during its repack, keeping every checkpoint and writing no record", async t => {
    const fixture = await HousekeepingStore.startAsync(t);
    await fixture.leaveAsync("old packed", true);
    const cancel = new CancelFixture(t);
    fixture.harness.context.watchStart = command => {
      if (command === "repack")
        cancel.cancel();
    };

    await assert.rejects(new StoreHousekeeping(fixture.git, plentyAsync, fixture.harness.context.log, fixture.harness.clock).runAsync(fixture.store, cancel.signal), cancel.reason);

    assert.equal(existsSync(fixture.store.housekeepingFile), false);
    assert.deepEqual(CheckpointsContext.messagesOf(fixture.harness.context.log).filter(u => u.startsWith("Packing the store")), [
      "Packing the store of the folder project-1: stopped; stop 0 ms, temporary files 0 ms, reference locks 0 ms, count objects 0 ms, free space 0 ms, pack refs 0 ms, stop 0 ms, " +
        "loose size 0 ms."
    ]);
    assert.deepEqual(fixture.harness.context.running, []);
    fixture.harness.context.watchStart = () => undefined;
    await fixture.checkWholeAsync();
  });

  it("waits an hour after a stopped comparison, or 20 times as long as it ran if that's more, and meanwhile packs the files as they are", async t => {
    const fixture = await HousekeepingStore.startAsync(t);
    await fixture.growAsync(11);
    const { clock, context } = fixture.harness;
    const housekeeping = new StoreHousekeeping(fixture.git, plentyAsync, context.log, clock);
    const start = context.requests.length;
    const hour = 60 * 60 * 1000;
    const during: HousekeepingRecord[] = [];
    // Stops the pass once its repack has run that long, after the record its start wrote was read.
    const stopAsync = async (milliseconds: number): Promise<number> => {
      const cancel = new CancelFixture(t);
      context.watchStart = command => {
        if (command !== "repack")
          return;
        during.push(StoreFile.parse(fixture.store.housekeepingFile, readFileSync(fixture.store.housekeepingFile, "utf8"), u => HousekeepingRecord.fromJson(u)));
        clock.tick(milliseconds);
        cancel.cancel();
      };
      const began = clock.now();
      await assert.rejects(housekeeping.runAsync(fixture.store, cancel.signal), cancel.reason);
      context.watchStart = () => undefined;
      assert.deepEqual([during.at(-1)?.comparisonTried, during.at(-1)?.comparisonWait], [began, hour]);
      const record = await fixture.readRecordAsync();
      assert.equal(record?.comparisonTried, began + milliseconds);
      return Number(record?.comparisonWait);
    };
    const passAsync = async (): Promise<void> => assert.equal(await housekeeping.runAsync(fixture.store, new AbortController().signal), true);

    const short = await stopAsync(1_000);
    await passAsync();
    clock.tick(hour - 1);
    await passAsync();
    const early = fixture.comparisonsSince(start);
    clock.tick(1);
    const long = await stopAsync(hour);
    clock.tick(20 * hour - 1);
    await passAsync();
    const waiting = fixture.comparisonsSince(start);
    clock.tick(1);
    await passAsync();

    assert.deepEqual([short, long], [hour, 20 * hour]);
    assert.deepEqual(early, [true, false]);
    assert.deepEqual(waiting, [true, false, true]);
    assert.deepEqual(fixture.comparisonsSince(start), [true, false, true, true]);
    assert.equal((await fixture.readRecordAsync())?.comparisonTried, null);
    assert.deepEqual((await readdir(fixture.packFolder)).filter(u => !u.startsWith("pack-")), []);
    await fixture.checkWholeAsync();
  });

  it("keeps what a comparison did when the pass is stopped at any command after it, and doesn't compare again", async t => {
    for (const stoppedAt of ["count-objects", "prune"]) {
      const fixture = await HousekeepingStore.startAsync(t);
      await fixture.growAsync(11);
      const { clock, context } = fixture.harness;
      const housekeeping = new StoreHousekeeping(fixture.git, plentyAsync, context.log, clock);
      const start = context.requests.length;
      const cancel = new CancelFixture(t);
      context.watchStart = command => {
        if (command === stoppedAt && fixture.comparisonsSince(start).length === 1)
          cancel.cancel();
      };

      await assert.rejects(housekeeping.runAsync(fixture.store, cancel.signal), cancel.reason, stoppedAt);
      context.watchStart = () => undefined;
      const stopped = await fixture.readRecordAsync();
      assert.equal(await housekeeping.runAsync(fixture.store, new AbortController().signal), true);

      assert.deepEqual([stopped?.fullPass, stopped?.comparisonTried], [null, null], stoppedAt);
      assert.ok(Number(stopped?.comparedSize) > 11 * 1024, stoppedAt);
      assert.deepEqual(fixture.comparisonsSince(start), [true, false], stoppedAt);
      assert.equal((await fixture.readRecordAsync())?.fullPass, clock.now(), stoppedAt);
      await fixture.checkWholeAsync();
    }
  });
});
