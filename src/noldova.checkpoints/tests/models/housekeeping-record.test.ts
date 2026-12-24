/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { JsonException } from "@noldova/context.json";

import { StoreFileUnreadableException, UnsupportedStoreFormatException } from "../../src/api/index.ts";
import { HousekeepingRecord } from "../../src/models/housekeeping-record.ts";
import { StoreFile } from "../../src/services/store-file.ts";

describe("HousekeepingRecord", { concurrency: true }, () => {
  const read = (text: string): HousekeepingRecord => StoreFile.parse("housekeeping.json", text, t => HousekeepingRecord.fromJson(t));

  it("writes and reads when the store's last full pass ended and what its comparison knows, with its format version", () => {
    const done = new HousekeepingRecord(1_760_000_000_000, 2_048, null, 0);
    const tried = new HousekeepingRecord(null, 0, 1_760_000_000_000, 3_600_000);

    assert.deepEqual(done.toJson(), { formatVersion: 2, fullPass: 1_760_000_000_000, comparedSize: 2_048, comparisonTried: null, comparisonWait: 0 });
    assert.deepEqual(HousekeepingRecord.fromJson(done.toJson()), done);
    assert.deepEqual(HousekeepingRecord.fromJson(tried.toJson()), tried);
  });

  it("reads a record of format version 1, which knew only the last full pass, as a store whose files were never compared", () => {
    assert.deepEqual(read(JSON.stringify({ formatVersion: 1, fullPass: 5 })), new HousekeepingRecord(5, 0, null, 0));
  });

  it("lets a stopped comparison wait its time and no longer, and not at all once the clock went back", () => {
    const record = new HousekeepingRecord(0, 0, 1_000, 500);

    assert.deepEqual([999, 1_000, 1_499, 1_500].map(t => record.isComparisonWaiting(t)), [false, true, true, false]);
    assert.deepEqual([999, 1_000, 1_499, 1_500].map(t => record.isComparisonLeft(t)), [true, false, false, true]);
    assert.deepEqual([HousekeepingRecord.none.isComparisonWaiting(0), HousekeepingRecord.none.isComparisonLeft(0)], [false, false]);
    assert.deepEqual(record.withoutComparison(1_499, 7), record);
    assert.deepEqual(record.withoutComparison(1_500, 7), new HousekeepingRecord(0, 0, null, 0));
  });

  it("lets a stopped comparison wait an hour, 20 times as long as it ran if that's more, and a day at most", () => {
    const minute = 60_000;
    const waitOf = (ran: number): number => new HousekeepingRecord(5, 7, null, 0).withComparisonStopped(1_000, ran).comparisonWait;

    assert.deepEqual([0, 3 * minute, 3 * minute + 0.5, 72 * minute, 600 * minute].map(waitOf), [60 * minute, 60 * minute, 60 * minute + 20, 1_440 * minute, 1_440 * minute]);
    assert.deepEqual(new HousekeepingRecord(5, 7, null, 0).withComparisonStopped(1_000, 0), new HousekeepingRecord(5, 7, 1_000, 60 * minute));
  });

  it("counts a store as grown once 10 MiB came since its files were compared, or a tenth of its size then if that's more", () => {
    const hasGrown = (compared: number, size: number): boolean => new HousekeepingRecord(0, compared, null, 0).hasGrown(size);

    assert.deepEqual([hasGrown(0, 10_239), hasGrown(0, 10_240), hasGrown(200_000, 219_999), hasGrown(200_000, 220_000)], [false, true, false, true]);
  });

  it("refuses a record of a format version it doesn't read, one without its time, and one with a field it doesn't know", () => {
    const unreadable = (cause: Error) => (error: unknown): boolean => error instanceof StoreFileUnreadableException && error.file === "housekeeping.json"
      && error.cause instanceof Error && error.cause.constructor === cause.constructor && error.cause.message === cause.message;
    assert.throws(() => read(JSON.stringify({ formatVersion: 3, fullPass: 0 })), unreadable(new UnsupportedStoreFormatException("3")));
    assert.throws(() => read(JSON.stringify({ formatVersion: 1 })), unreadable(new JsonException("The field is required.", "HousekeepingRecord.fullPass")));
    assert.throws(() => read(JSON.stringify({ formatVersion: 1, fullPass: "0" })), unreadable(new JsonException("Expected a number.", "HousekeepingRecord.fullPass")));
    assert.throws(() => read(JSON.stringify({ formatVersion: 1, fullPass: 0, comparedSize: 0 })),
      unreadable(new JsonException("The field is not part of this record, which accepts no unknown fields.", "HousekeepingRecord.comparedSize")));
    assert.throws(() => read(JSON.stringify({ formatVersion: 2, fullPass: 0 })), unreadable(new JsonException("The field is required.", "HousekeepingRecord.comparedSize")));
    assert.throws(() => read(JSON.stringify({ formatVersion: 1, fullPass: 0, lightPass: 0 })),
      unreadable(new JsonException("The field is not part of this record, which accepts no unknown fields.", "HousekeepingRecord.lightPass")));
  });
});
