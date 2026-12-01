/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export interface WatchHandle {
  close(): void;
}

// Starts watching a folder, giving each changed path relative to it with `/` between names, or null when changes may have
// been missed, and calling lose when the watch ends on its own; null when the folder can't be watched.
export type WatchOpener = (folder: string, note: (path: string | null) => void, lose: () => void) => Promise<WatchHandle | null>;
