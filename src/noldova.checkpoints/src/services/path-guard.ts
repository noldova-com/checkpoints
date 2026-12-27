/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { RestoreFolderChangedException } from "../exceptions/restore-folder-changed.exception.ts";
import { Resources } from "../resources.ts";
import { RelativePath } from "./relative-path.ts";
import { RestorePaths } from "./restore-paths.ts";

export class PathGuard {
  private readonly folder: string;
  private readonly ids: Map<string, string>;

  public constructor(folder: string, ids: ReadonlyMap<string, string>) {
    this.folder = folder;
    this.ids = new Map(ids);
  }

  public async checkAsync(relativePath: string): Promise<void> {
    await this.checkFolderAsync(RelativePath.parentOf(relativePath), relativePath);
  }

  // Gives the folder's file id.
  public async checkFolderAsync(relativeFolder: string, changing: string = relativeFolder): Promise<string> {
    let fileId = "";
    const folders = [""];
    for (let folder = relativeFolder; folder !== ""; folder = RelativePath.parentOf(folder))
      folders.splice(1, 0, folder);
    for (const folder of folders) {
      const stats = await RestorePaths.lstatAsync(RestorePaths.locationOf(this.folder, folder));
      if (Object.isNull(stats) || !RestorePaths.isFolder(stats))
        throw new RestoreFolderChangedException(changing, folder);
      fileId = RestorePaths.fileIdOf(stats);
      const known = this.ids.get(folder);
      if (Object.isUndefined(known))
        this.ids.set(folder, fileId);
      else if (known !== fileId)
        throw new RestoreFolderChangedException(changing, folder);
    }
    return fileId;
  }

  // A folder the restore renames stays the folder it was, and so do the folders in it, so each is told by the same id under
  // its new path too. One the restore made there itself is another folder than the one it stands for.
  public carry(from: string, to: string, made: ReadonlyMap<string, string | null>): void {
    for (const [folder, fileId] of [...this.ids]) {
      const carried = `${to}${folder.slice(from.length)}`;
      if (RelativePath.isWithin(folder, from) && !PathGuard.isMade(carried, to, made))
        this.ids.set(carried, fileId);
    }
  }

  public remember(relativeFolder: string, fileId: string): void {
    this.ids.set(relativeFolder, fileId);
  }

  // Takes the folder that is there now for the one the restore made, and gives its file id.
  public async renewAsync(relativeFolder: string): Promise<string> {
    for (const folder of [...this.ids.keys()])
      if (folder === relativeFolder || folder.startsWith(`${relativeFolder}${Resources.relativePathSeparator}`))
        this.ids.delete(folder);
    return await this.checkFolderAsync(relativeFolder);
  }

  // Whether the restore made a folder, or one above it up to a top one.
  private static isMade(relativeFolder: string, top: string, made: ReadonlyMap<string, string | null>): boolean {
    for (let folder = relativeFolder; RelativePath.isWithin(folder, top); folder = RelativePath.parentOf(folder))
      if (made.has(folder))
        return true;
    return false;
  }
}
