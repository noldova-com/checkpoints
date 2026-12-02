/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// How one file's event came: in time, after the daemon's wait, or unknown, as the test process stalled past the wait.
export enum FileEventTry {
  Seen = "Seen",
  Late = "Late",
  Stalled = "Stalled"
}
