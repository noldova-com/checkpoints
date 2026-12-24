/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { GitRunner } from "../services/git-runner.ts";
import type { FolderStore } from "./folder-store.ts";

export interface WatchHandle {
  // Ends the watch, once its daemon has stopped.
  close(): Promise<void>;

  // Notes every change the system has for the watch up to now, so a capture's walk or a compare's read misses none made
  // before it.
  flushAsync(): Promise<void>;
}

// Starts watching a store's folder, giving each changed path relative to it with `/` between names, or null when changes
// may have been missed, and calling lose with why when the watch ends on its own; null when the folder can't be watched.
// The signal ends a wait on a folder that doesn't answer before the watch runs; a running watch doesn't end with it.
export type WatchOpener = (git: GitRunner, store: FolderStore, folder: string, note: (path: string | null) => void, lose: (reason: string) => void,
  signal: AbortSignal) =>
  Promise<WatchHandle | null>;

// A watch opener with the module's Git given.
export type StoreWatchOpener = (store: FolderStore, folder: string, note: (path: string | null) => void, lose: (reason: string) => void,
  signal: AbortSignal) =>
  Promise<WatchHandle | null>;
