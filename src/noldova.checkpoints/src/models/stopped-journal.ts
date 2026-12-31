/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FolderStore } from "./folder-store.ts";
import type { JournalReading } from "./journal-reading.ts";

// The journal a stopped restore left in a store.
export class StoppedJournal {
  public readonly reading: JournalReading;
  public readonly store: FolderStore;

  public constructor(store: FolderStore, reading: JournalReading) {
    this.reading = reading;
    this.store = store;
  }
}
