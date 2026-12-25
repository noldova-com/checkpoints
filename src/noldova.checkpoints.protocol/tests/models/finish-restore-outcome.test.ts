/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FinishRestoreOutcome, UnknownFinishRestoreOutcomeException } from "@noldova/checkpoints.protocol";

describe("FinishRestoreOutcome", { concurrency: true }, () => {
  it("writes and reads each outcome by its name", () => {
    const outcomes = [FinishRestoreOutcome.CleanupHeldUp, FinishRestoreOutcome.FolderMissing, FinishRestoreOutcome.HeldUp, FinishRestoreOutcome.NoRestore,
      FinishRestoreOutcome.OtherFolder, FinishRestoreOutcome.RecordUnreadable, FinishRestoreOutcome.Restored, FinishRestoreOutcome.RolledBack];
    const names = ["CleanupHeldUp", "FolderMissing", "HeldUp", "NoRestore", "OtherFolder", "RecordUnreadable", "Restored", "RolledBack"];

    assert.deepEqual(outcomes.map(t => t.toJson()), names);
    assert.deepEqual(names.map(t => FinishRestoreOutcome.fromJson(t)), outcomes);
  });

  it("refuses a name it doesn't know", () => {
    assert.throws(() => FinishRestoreOutcome.fromJson("Missing"), new UnknownFinishRestoreOutcomeException("Missing"));
  });
});
