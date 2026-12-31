/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";
import { CheckpointsException } from "./checkpoints.exception.ts";

export class WriteStoppedException extends CheckpointsException {
  public readonly written: number;
  public readonly length: number;

  public constructor(written: number, length: number) {
    super(Resources.formatWriteStopped(written, length));

    this.written = written;
    this.length = length;
  }
}
