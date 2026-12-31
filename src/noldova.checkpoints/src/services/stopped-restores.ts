/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { Dirent } from "node:fs";
import path from "node:path";

import "@noldova/context.core";

import { FolderPlace } from "../models/folder-place.ts";
import { FolderStore } from "../models/folder-store.ts";
import type { JournalReading } from "../models/journal-reading.ts";
import { StoppedJournal } from "../models/stopped-journal.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { RestoreJournal } from "./restore-journal.ts";
import { RestoreLeftovers } from "./restore-leftovers.ts";
import { RestoreMark } from "./restore-mark.ts";
import { RestorePaths } from "./restore-paths.ts";

// Finds the restores that stopped partway in a folder, whichever identity they were made under: a journal holds the folder's own file id.
export class StoppedRestores {
  private readonly isStoppedAsync: (store: FolderStore) => Promise<boolean>;
  private readonly journals: (file: string) => RestoreJournal;
  private readonly moduleFolder: string;

  public constructor(moduleFolder: string, journals: (file: string) => RestoreJournal, isStoppedAsync: (store: FolderStore) => Promise<boolean>) {
    this.isStoppedAsync = isStoppedAsync;
    this.journals = journals;
    this.moduleFolder = moduleFolder;
  }

  // The folder under a path, the same for each of its names, or null when there is none. It fails when the system can't tell, as the folder
  // may be there all the same.
  public static async placeOfAsync(folder: string): Promise<FolderPlace | null> {
    return await Failures.recoverAsync(StoppedRestores.readPlaceAsync(folder), t => Failures.isAbsent(t), null);
  }

  // The stores of the other identities whose restore stopped in the folder, or may have: when even the first record of a journal can't be read,
  // it names no folder, so a restore's own folder that no other journal names may be of that one.
  public async findAsync(place: FolderPlace, own: string): Promise<readonly FolderStore[]> {
    const names = (await this.listAsync()).filter(t => t.isDirectory() && Resources.identityPattern.test(t.name)).map(t => t.name);
    const journals = (await Promise.all(names.map(async t => await this.readAsync(new FolderStore(this.moduleFolder, t))))).filter(t => !Object.isNull(t));
    const others = journals.filter(t => t.store.identity !== own);
    const hasUnnamed = others.some(t => Object.isNull(t.reading.begun)) && await StoppedRestores.hasUnnamedAsync(place, journals);
    const areThere = await Promise.all(others.map(async t => await StoppedRestores.isThereAsync(place, t.reading, hasUnnamed)));
    return others.filter((_, u) => areThere[u] === true).map(t => t.store);
  }

  private async readAsync(store: FolderStore): Promise<StoppedJournal | null> {
    const reading = await this.isStoppedAsync(store) ? await this.journals(store.restoreFile).peekAsync() : null;
    return Object.isNull(reading) ? null : new StoppedJournal(store, reading);
  }

  private static async isThereAsync(place: FolderPlace, { begun, records }: JournalReading, hasUnnamed: boolean): Promise<boolean> {
    if (Object.isNull(begun))
      return hasUnnamed;
    return begun.folders.get("") === place.id || !Object.isNull(await RestoreMark.changeAsync(place.path, begun, records));
  }

  // Whether the folder holds a restore's own folder that none of the journals names.
  private static async hasUnnamedAsync(place: FolderPlace, journals: readonly StoppedJournal[]): Promise<boolean> {
    const named = new Set(journals.map(t => t.reading.begun?.staging));
    return (await RestoreLeftovers.ownFoldersAsync(place.path)).some(t => !named.has(t));
  }

  private async listAsync(): Promise<readonly Dirent[]> {
    return await Failures.recoverAsync(DiskFiles.promises.readdir(path.join(this.moduleFolder, Resources.foldersFolder), { withFileTypes: true }), t => Failures.isAbsent(t), []);
  }

  private static async readPlaceAsync(folder: string): Promise<FolderPlace | null> {
    const whole = await DiskFiles.promises.realpath(folder);
    const stats = await DiskFiles.promises.stat(whole, { bigint: true });
    return stats.isDirectory() ? new FolderPlace(RestorePaths.fileIdOf(stats), whole) : null;
  }
}
