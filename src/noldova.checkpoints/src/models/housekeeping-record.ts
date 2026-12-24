/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { StoreFormat } from "../services/store-format.ts";

// When the store's last full pass ended, the store's size in KiB as its files were last compared, and, while a comparison
// that didn't end is left, when it was last tried and how long it waits from then.
export class HousekeepingRecord {
  private static readonly FIELDS: readonly string[] = [
    Resources.formatVersionField, Resources.fullPassField, Resources.comparedSizeField, Resources.comparisonTriedField, Resources.comparisonWaitField
  ];
  private static readonly FIELDS_OF_VERSION_1: readonly string[] = [Resources.formatVersionField, Resources.fullPassField];
  public static readonly none: HousekeepingRecord = new HousekeepingRecord(null, 0, null, 0);

  public readonly comparedSize: number;
  public readonly comparisonTried: number | null;
  public readonly comparisonWait: number;
  public readonly fullPass: number | null;

  public constructor(fullPass: number | null, comparedSize: number, comparisonTried: number | null, comparisonWait: number) {
    this.comparedSize = comparedSize;
    this.comparisonTried = comparisonTried;
    this.comparisonWait = comparisonWait;
    this.fullPass = fullPass;
  }

  public static fromJson(value: unknown): HousekeepingRecord {
    const reader = StoreFormat.read(value, Resources.housekeepingRecordModel, HousekeepingRecord.FIELDS);
    if (StoreFormat.readVersion(reader, [Resources.formatVersion, Resources.housekeepingFormatVersion]) === Resources.formatVersion) {
      StoreFormat.read(value, Resources.housekeepingRecordModel, HousekeepingRecord.FIELDS_OF_VERSION_1);
      return new HousekeepingRecord(reader.readNumber(Resources.fullPassField), 0, null, 0);
    }
    return new HousekeepingRecord(StoreFormat.readNullableNumber(reader, Resources.fullPassField), reader.readNumber(Resources.comparedSizeField),
      StoreFormat.readNullableNumber(reader, Resources.comparisonTriedField), reader.readNumber(Resources.comparisonWaitField));
  }

  // A time later than now, as after the clock went back, counts as past.
  public isFullPassDue(time: number): boolean {
    return Object.isNull(this.fullPass) || time - this.fullPass >= Resources.fullPassInterval || time < this.fullPass;
  }

  public isComparisonLeft(time: number): boolean {
    return !Object.isNull(this.comparisonTried) && !this.isComparisonWaiting(time);
  }

  public isComparisonWaiting(time: number): boolean {
    return !Object.isNull(this.comparisonTried) && time >= this.comparisonTried && time - this.comparisonTried < this.comparisonWait;
  }

  // Whether the store of that size grew enough since its files were last compared to compare them again.
  public hasGrown(size: number): boolean {
    return size - this.comparedSize >= Math.max(Resources.comparisonGrowth, this.comparedSize / Resources.comparisonGrowthShare);
  }

  public withComparisonTried(time: number, wait: number): HousekeepingRecord {
    return new HousekeepingRecord(this.fullPass, this.comparedSize, time, wait);
  }

  // After a comparison that ran that many milliseconds before it was stopped or failed. The wait has a longest, since the
  // time it ran may count a night the computer slept.
  public withComparisonStopped(time: number, ran: number): HousekeepingRecord {
    const wait = Math.max(Resources.comparisonWait, Math.ceil(ran) * Resources.comparisonWaitFactor);
    return this.withComparisonTried(time, Math.min(Resources.longestComparisonWait, wait));
  }

  public withCompared(size: number): HousekeepingRecord {
    return new HousekeepingRecord(this.fullPass, size, null, 0);
  }

  // A store that shrank without a comparison counts its growth from its size now.
  public withoutComparison(time: number, size: number): HousekeepingRecord {
    const waits = this.isComparisonWaiting(time);
    return new HousekeepingRecord(this.fullPass, Math.min(this.comparedSize, size), waits ? this.comparisonTried : null, waits ? this.comparisonWait : 0);
  }

  public withFullPass(time: number): HousekeepingRecord {
    return new HousekeepingRecord(time, this.comparedSize, this.comparisonTried, this.comparisonWait);
  }

  public toJson(): JsonObject {
    return {
      [Resources.formatVersionField]: Resources.housekeepingFormatVersion,
      [Resources.fullPassField]: this.fullPass,
      [Resources.comparedSizeField]: this.comparedSize,
      [Resources.comparisonTriedField]: this.comparisonTried,
      [Resources.comparisonWaitField]: this.comparisonWait
    };
  }
}
