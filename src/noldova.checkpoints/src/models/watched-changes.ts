/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class WatchedChanges {
  public readonly checkpoint: string;
  public readonly paths: readonly string[];

  public constructor(checkpoint: string, paths: readonly string[]) {
    this.checkpoint = checkpoint;
    this.paths = paths;
  }
}
