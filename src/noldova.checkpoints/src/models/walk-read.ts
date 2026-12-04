/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { UnreadPath } from "@noldova/checkpoints.protocol";

import type { FolderFile } from "./folder-file.ts";
import type { LargeFile } from "./large-file.ts";

export class WalkRead {
  public readonly files: ReadonlyMap<string, FolderFile>;
  public readonly unreadPaths: readonly UnreadPath[];
  public readonly largeFiles: readonly LargeFile[];

  public constructor(files: ReadonlyMap<string, FolderFile>, unreadPaths: readonly UnreadPath[], largeFiles: readonly LargeFile[]) {
    this.files = files;
    this.unreadPaths = unreadPaths;
    this.largeFiles = largeFiles;
  }
}
