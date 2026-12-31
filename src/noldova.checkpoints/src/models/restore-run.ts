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

  // Has the guard tell each folder a journal says was renamed, and those in it, by the ids they had under their old paths, and
  // each it says was made by the id it got.
  public carryRenamed(records: readonly JournalRecord[]): void {
    const made = RestoreRun.madeFolders(records);
    for (const record of records)
      if (record.type === JournalRecordType.Renamed)
        this.guard.carry(record.readFrom(), record.readPath(), made);
    for (const [folder, fileId] of made)
      if (!Object.isNull(fileId))
        this.guard.remember(folder, fileId);
  }

  // The folders a journal says the restore made, each with its file id where the journal has it. One it renamed into place has
  // a record of the rename after that of its creation, so it isn't one of them. One it made after all, as the folder to rename
  // was gone when it resumed, has a record with its id after that.
  public static madeFolders(records: readonly JournalRecord[]): ReadonlyMap<string, string | null> {
    const made = new Map<string, string | null>();
    for (const record of records)
      if (record.type === JournalRecordType.Created)
        made.set(record.readPath(), record.fileId);
      else if (record.type === JournalRecordType.Renamed)
        made.delete(record.readPath());
    return made;
  }

  // The ids a journal has for the files a step put in place, each with whether its copy was finished. A copy without that record may
  // have been cut off, also one whose id an earlier finished copy had.
  public static copiesOf(records: readonly JournalRecord[], step: number, types: readonly JournalRecordType[]): ReadonlyMap<string, boolean> {
    const copies = new Map<string, boolean>();
    for (const { fileId, type } of records.filter(t => t.step === step))
      if (!Object.isNull(fileId) && (types.includes(type) || type === JournalRecordType.Copied && copies.has(fileId)))
        copies.set(fileId, type === JournalRecordType.Copied);
    return copies;
  }

  // Checks the folders of a change between a path and the restore's own folder. A change that is tried again checks them before each try,
  // since another folder, even a copy with the same names, may have taken their place between two.
  public async checkAsync(relativePath: string): Promise<void> {
    await this.guard.checkFolderAsync(this.script.staging, relativePath);
    await this.guard.checkAsync(relativePath);
  }

  public locationOf(relativePath: string): string {
    return RestorePaths.locationOf(this.folder, relativePath);
  }
}
