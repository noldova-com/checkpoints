/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What an operation gave in a turn it could use.
export class FolderAnswer<T> {
  public readonly value: T;

  public constructor(value: T) {
    this.value = value;
  }
}
