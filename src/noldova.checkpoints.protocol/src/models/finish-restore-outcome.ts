/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { UnknownFinishRestoreOutcomeException } from "../exceptions/unknown-finish-restore-outcome.exception.ts";

export class FinishRestoreOutcome {
  public static readonly CleanupHeldUp: FinishRestoreOutcome = new FinishRestoreOutcome("CleanupHeldUp");
  public static readonly FolderMissing: FinishRestoreOutcome = new FinishRestoreOutcome("FolderMissing");
  public static readonly HeldUp: FinishRestoreOutcome = new FinishRestoreOutcome("HeldUp");
  public static readonly NoRestore: FinishRestoreOutcome = new FinishRestoreOutcome("NoRestore");
  public static readonly OtherFolder: FinishRestoreOutcome = new FinishRestoreOutcome("OtherFolder");
  public static readonly RecordUnreadable: FinishRestoreOutcome = new FinishRestoreOutcome("RecordUnreadable");
  public static readonly Restored: FinishRestoreOutcome = new FinishRestoreOutcome("Restored");
  public static readonly RolledBack: FinishRestoreOutcome = new FinishRestoreOutcome("RolledBack");
  private static readonly ALL: readonly FinishRestoreOutcome[] = [
    FinishRestoreOutcome.CleanupHeldUp, FinishRestoreOutcome.FolderMissing, FinishRestoreOutcome.HeldUp, FinishRestoreOutcome.NoRestore,
    FinishRestoreOutcome.OtherFolder, FinishRestoreOutcome.RecordUnreadable, FinishRestoreOutcome.Restored, FinishRestoreOutcome.RolledBack
  ];
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static fromJson(value: unknown): FinishRestoreOutcome {
    const outcome = FinishRestoreOutcome.ALL.find(t => t.value === value);
    if (Object.isUndefined(outcome))
      throw new UnknownFinishRestoreOutcomeException(String(value));
    return outcome;
  }

  public toJson(): string {
    return this.value;
  }
}
