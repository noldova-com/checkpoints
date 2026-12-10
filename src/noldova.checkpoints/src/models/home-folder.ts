/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import path from "node:path";

import { Resources } from "../resources.ts";

export class HomeFolder {
  public readonly folder: string;

  public constructor(folder: string) {
    this.folder = path.resolve(folder);
  }

  public isWithin(folder: string): boolean {
    const relative = path.relative(path.resolve(folder), this.folder);
    return !path.isAbsolute(relative) && relative.split(path.sep)[0] !== Resources.parentSegment;
  }
}
