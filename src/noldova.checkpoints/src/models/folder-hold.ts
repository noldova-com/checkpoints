/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// Whether a restore of another identity holds a folder up: none does, one that stopped can't be ended, the folder is missing, so none could be
// looked for and the folder isn't read in this call even when it is back, or the module couldn't find out, which counts as held.
export class FolderHold {
  public static readonly Free: FolderHold = new FolderHold("Free");
  public static readonly Held: FolderHold = new FolderHold("Held");
  public static readonly Missing: FolderHold = new FolderHold("Missing");
  public static readonly Unknown: FolderHold = new FolderHold("Unknown");

  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }
}
