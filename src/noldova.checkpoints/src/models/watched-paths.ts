/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { CheckpointRecord } from "./checkpoint-record.ts";

export class WatchedPaths {
  public readonly base: CheckpointRecord;
  public readonly paths: readonly string[];

  public constructor(paths: readonly string[], base: CheckpointRecord) {
    this.base = base;
    this.paths = paths;
  }
}
