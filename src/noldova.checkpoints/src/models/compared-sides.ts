/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { SideListing } from "./side-listing.ts";

// The two sides a comparison lists: a checkpoint, and another checkpoint or the folder now.
export class ComparedSides {
  public readonly after: SideListing;
  public readonly before: SideListing;

  public constructor(before: SideListing, after: SideListing) {
    this.after = after;
    this.before = before;
  }
}
