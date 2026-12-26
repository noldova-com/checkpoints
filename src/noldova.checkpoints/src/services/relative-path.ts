/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class RelativePath {
  public static join(folderPath: string, name: string): string {
    return folderPath === "" ? name : `${folderPath}${Resources.relativePathSeparator}${name}`;
  }

  public static isWithin(relativePath: string, folderPath: string): boolean {
    return relativePath === folderPath || relativePath.startsWith(`${folderPath}${Resources.relativePathSeparator}`);
  }

  public static parentOf(relativePath: string): string {
    const end = relativePath.lastIndexOf(Resources.relativePathSeparator);
    return end === -1 ? "" : relativePath.slice(0, end);
  }

  // Every folder the paths are under, each once, asking no folder twice, as a folder's index can hold hundreds of thousands
  // of paths.
  public static foldersAbove(relativePaths: readonly string[]): ReadonlySet<string> {
    const folders = new Set<string>();
    for (const relativePath of relativePaths)
      for (let folder = RelativePath.parentOf(relativePath); folder !== "" && !folders.has(folder); folder = RelativePath.parentOf(folder))
        folders.add(folder);
    return folders;
  }
}
