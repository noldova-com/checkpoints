/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// Where the app's databases, and the files SQLite keeps beside them, belong under a folder, whether they are there now or not.
export class DatabasePlaces {
  private readonly folder: string;
  private readonly root: string;

  public constructor(root: string, folder: string) {
    this.folder = folder;
    this.root = root;
  }

  public includes(relativePath: string): boolean {
    const location = path.join(this.folder, ...relativePath.split(Resources.relativePathSeparator));
    return Resources.databasePlacePattern.test(path.relative(this.root, location).split(path.sep).join(Resources.relativePathSeparator));
  }
}
