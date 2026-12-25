/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { RestoreOutcome, type Checkpoint, type FilesNotPutBack } from "@noldova/checkpoints.protocol";

export class FinishedRestore {
  public static readonly HeldUp: FinishedRestore = new FinishedRestore(RestoreOutcome.HeldUp, null, false, []);
  public static readonly None: FinishedRestore = new FinishedRestore(RestoreOutcome.RolledBack, null, true, []);

  public readonly isClosed: boolean;
  public readonly notPutBack: readonly FilesNotPutBack[];
  public readonly outcome: RestoreOutcome;
  public readonly paths: readonly string[];
  public readonly recovered: Checkpoint | null;

  public constructor(outcome: RestoreOutcome, recovered: Checkpoint | null, isClosed: boolean, notPutBack: readonly FilesNotPutBack[], paths: readonly string[] = []) {
    this.isClosed = isClosed;
    this.notPutBack = notPutBack;
    this.outcome = outcome;
    this.paths = paths;
    this.recovered = recovered;
  }
}
