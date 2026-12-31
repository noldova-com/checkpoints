/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What a call does with the folder itself: reads it, changes it, or uses only its store, which still may have a stopped restore to end.
export class FolderUse {
  public static readonly Changes: FolderUse = new FolderUse("Changes");
  public static readonly Reads: FolderUse = new FolderUse("Reads");
  public static readonly Store: FolderUse = new FolderUse("Store");

  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}
