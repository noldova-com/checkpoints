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
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import type { RestoreJournal } from "./restore-journal.ts";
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

  // The folder under a path, the same for each of its names, or null when there is none.
  public static async placeOfAsync(folder: string): Promise<FolderPlace | null> {
    return await Failures.recoverAsync(StoppedRestores.readPlaceAsync(folder), t => Failures.isAbsent(t), null);
  }

  // The stores of the other identities whose restore stopped in the folder. One whose journal can't be read names no folder, so it is left to its own identity.
  public async findAsync(place: FolderPlace, own: string): Promise<readonly FolderStore[]> {
    const names = (await this.listAsync()).filter(t => t.isDirectory() && t.name !== own && Resources.identityPattern.test(t.name)).map(t => t.name);
    const stores = await Promise.all(names.map(async t => await this.ofFolderAsync(new FolderStore(this.moduleFolder, t), place)));
    return stores.filter(t => !Object.isNull(t));
  }

  private async ofFolderAsync(store: FolderStore, place: FolderPlace): Promise<FolderStore | null> {
    if (!await this.isStoppedAsync(store))
      return null;
    const reading = await this.journals(store.restoreFile).peekAsync();
    if (Object.isNull(reading) || Object.isNull(reading.script))
      return null;
    const isSame = reading.script.folders.get("") === place.id || !Object.isNull(await RestoreMark.changeAsync(place.path, reading.script, reading.records));
    return isSame ? store : null;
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
