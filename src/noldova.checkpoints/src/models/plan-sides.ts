/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FolderFile } from "./folder-file.ts";
import type { SideListing } from "./side-listing.ts";
import type { WalkKeeps } from "./walk-keeps.ts";
import type { WalkResult } from "./walk-result.ts";

// The checkpoint and the folder a plan compares, at the paths it walked, and what the folder keeps as it is.
export class PlanSides {
  public readonly keeps: WalkKeeps;
  public readonly now: SideListing<FolderFile>;
  public readonly saved: SideListing;
  public readonly walk: WalkResult;

  public constructor(saved: SideListing, now: SideListing<FolderFile>, walk: WalkResult, keeps: WalkKeeps) {
    this.keeps = keeps;
    this.now = now;
    this.saved = saved;
    this.walk = walk;
  }
}
