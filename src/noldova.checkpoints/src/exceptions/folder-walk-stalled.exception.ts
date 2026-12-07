/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import { CheckpointsException } from "./checkpoints.exception.ts";

export class FolderWalkStalledException extends CheckpointsException {
  public readonly folder: string;
  public readonly milliseconds: number;

  public constructor(folder: string, milliseconds: number) {
    super(Resources.formatFolderWalkStalled(folder, milliseconds));

    this.folder = folder;
    this.milliseconds = milliseconds;
  }
}
