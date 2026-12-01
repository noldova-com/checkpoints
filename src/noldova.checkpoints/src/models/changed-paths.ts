/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class ChangedPaths {
  public readonly files: readonly string[];
  public readonly rulesChanged: boolean;

  public constructor(files: readonly string[], rulesChanged: boolean) {
    this.files = files;
    this.rulesChanged = rulesChanged;
  }

  public static parse(output: string): ChangedPaths {
    const paths = output.split(Resources.nulCharacter);
    return new ChangedPaths(paths.filter(t => t.startsWith(Resources.filesPrefix)).map(t => t.slice(Resources.filesPrefix.length)),
      paths.some(t => t.startsWith(Resources.rulesPrefix)));
  }
}
