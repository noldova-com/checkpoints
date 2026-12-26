/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { randomBytes } from "node:crypto";

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { Clock } from "./clock.ts";

export class CheckpointIdSource {
  private readonly clock: Clock;
  private last: bigint = 0n;

  public constructor(clock: Clock = Clock.system) {
    this.clock = clock;
  }

  // An id that sorts after every id this source gave and after the given one, the folder's newest, which another runtime may
  // have given while the clock was ahead.
  public next(newest: string | null): string {
    const now = BigInt(this.clock.now()) << Resources.checkpointIdCounterBits;
    const given = Object.isNull(newest) ? 0n : Resources.parseCheckpointIdOrder(newest);
    const before = given > this.last ? given : this.last;
    this.last = now > before ? now : before + 1n;
    const random = randomBytes(Resources.checkpointIdRandomBytes);
    const time = this.last >> Resources.checkpointIdCounterBits;
    const counter = this.last & Resources.checkpointIdCounterMask;
    const variant = (random.readUInt8(0) & Resources.uuidVariantMask) | Resources.uuidVariantBits;
    return Resources.formatCheckpointId(time, counter, variant, random.subarray(1).toString(Resources.hexEncoding));
  }
}
