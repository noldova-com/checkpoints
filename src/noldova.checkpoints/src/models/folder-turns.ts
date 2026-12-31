/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// The end of a folder's last operation that ran alone, and of those that share the folder since.
export class FolderTurns {
  public readonly alone: Promise<unknown>;
  public readonly shared: readonly Promise<unknown>[];

  public constructor(alone: Promise<unknown>, shared: readonly Promise<unknown>[]) {
    this.alone = alone;
    this.shared = shared;
  }
}
