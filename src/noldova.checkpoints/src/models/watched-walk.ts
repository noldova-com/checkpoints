/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { CheckpointRecord } from "./checkpoint-record.ts";
import type { WalkResult } from "./walk-result.ts";

export class WatchedWalk {
  public readonly base: CheckpointRecord;
  public readonly paths: readonly string[];
  public readonly walk: WalkResult;

  public constructor(paths: readonly string[], walk: WalkResult, base: CheckpointRecord) {
    this.base = base;
    this.paths = paths;
    this.walk = walk;
  }
}
