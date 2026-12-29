/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";
import { DataDirectory } from "@noldova/desktop.runtime";

import { DatabasePlaces } from "../models/database-places.ts";
import { ReadFailure } from "../models/read-failure.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";

// The databases the app keeps open in its data directory. On Linux and macOS, closing any handle of a file drops every lock the
// process holds on it, SQLite's too, so nothing in the module may open one of them.
export class AppDatabases {
  private readonly directory: DataDirectory;

  public constructor(moduleFolder: string) {
    this.directory = new DataDirectory(path.dirname(path.dirname(moduleFolder)));
  }

  public async fileIdsAsync(): Promise<ReadonlySet<string>> {
    const locations = (await this.locationsAsync()).flatMap(t => Resources.databaseFileSuffixes.map(u => `${t}${u}`));
    const ids = await Promise.all(locations.map(t => AppDatabases.fileIdOfAsync(t)));
    return new Set(ids.filter(t => !Object.isNull(t)));
  }

  public async placesInAsync(folder: string): Promise<DatabasePlaces> {
    return new DatabasePlaces(await AppDatabases.resolveAsync(this.directory.root), await AppDatabases.resolveAsync(folder));
  }

  private static async fileIdOfAsync(location: string): Promise<string | null> {
    const found = await DiskFiles.promises.stat(location, { bigint: true }).catch((t: unknown) => ReadFailure.of(t));
    return found instanceof ReadFailure ? null : Resources.formatFileId(found.dev, found.ino);
  }

  private static async namesInAsync(folder: string): Promise<readonly string[]> {
    const names = await DiskFiles.promises.readdir(folder).catch((t: unknown) => ReadFailure.of(t));
    return names instanceof ReadFailure ? [] : names;
  }

  private static async resolveAsync(folder: string): Promise<string> {
    const found = await DiskFiles.promises.realpath(folder).catch((t: unknown) => ReadFailure.of(t));
    return found instanceof ReadFailure ? folder : found;
  }

  private async locationsAsync(): Promise<readonly string[]> {
    const { ownershipDatabase, shellDatabase, backupsFolder, modulesFolder } = this.directory;
    const folders = (await AppDatabases.namesInAsync(modulesFolder)).map(t => path.join(modulesFolder, t));
    const databases = await Promise.all(folders.map(async t =>
      (await AppDatabases.namesInAsync(t)).filter(u => u.endsWith(Resources.databaseExtension)).map(u => path.join(t, u))));
    return [ownershipDatabase, shellDatabase, path.join(backupsFolder, Resources.backupGuardFile), ...databases.flat()];
  }
}
