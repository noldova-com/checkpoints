/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class ChangedPaths {
  public static parse(output: string): readonly string[] {
    return output.split(Resources.nulCharacter).filter(t => t.startsWith(Resources.filesPrefix)).map(t => t.slice(Resources.filesPrefix.length));
  }
}
