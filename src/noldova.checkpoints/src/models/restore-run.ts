/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { PathGuard } from "../services/path-guard.ts";
import type { RestoreJournal } from "../services/restore-journal.ts";
import { RestorePaths } from "../services/restore-paths.ts";
import type { FolderStore } from "./folder-store.ts";
import type { IndexEntry } from "./index-entry.ts";
import { JournalRecordType } from "./journal-record-type.ts";
import type { JournalRecord } from "./journal-record.ts";
import type { RestoreScript } from "./restore-script.ts";

export class RestoreRun {
  public readonly folder: string;
  public readonly guard: PathGuard;
  public readonly index: ReadonlyMap<string, IndexEntry>;
  public readonly journal: RestoreJournal;
  public readonly script: RestoreScript;
  public readonly store: FolderStore;

  public constructor(store: FolderStore, folder: string, script: RestoreScript, journal: RestoreJournal, guard: PathGuard, index: ReadonlyMap<string, IndexEntry>) {
    this.folder = folder;
    this.guard = guard;
    this.index = index;
    this.journal = journal;
    this.script = script;
    this.store = store;
  }

  // Has the guard tell each folder a journal says was renamed, and those in it, by the ids they had under their old paths.
  public carryRenamed(records: readonly JournalRecord[]): void {
    const made = RestoreRun.madeFolders(records);
    for (const record of records)
      if (record.type === JournalRecordType.Renamed)
        this.guard.carry(record.readFrom(), record.readPath(), made);
  }

  // The folders a journal says the restore made. One it renamed into place has a record of the rename after that of its
  // creation, and one it made after all, as the folder to rename was gone when it resumed, a record of its creation again.
  public static madeFolders(records: readonly JournalRecord[]): ReadonlySet<string> {
    const made = new Set<string>();
    for (const record of records)
      if (record.type === JournalRecordType.Created)
        made.add(record.readPath());
      else if (record.type === JournalRecordType.Renamed)
        made.delete(record.readPath());
    return made;
  }

  public locationOf(relativePath: string): string {
    return RestorePaths.locationOf(this.folder, relativePath);
  }
}
