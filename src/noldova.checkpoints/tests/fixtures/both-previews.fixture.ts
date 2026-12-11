/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { JsonObject } from "@noldova/context.json";

// A preview with the folder's watch, the one a walk of the whole folder gives, and the folders the watched one listed.
export class BothPreviews {
  public readonly listed: readonly string[];
  public readonly walked: JsonObject;
  public readonly watched: JsonObject;

  public constructor(watched: JsonObject, walked: JsonObject, listed: readonly string[]) {
    this.listed = listed;
    this.walked = walked;
    this.watched = watched;
  }
}
