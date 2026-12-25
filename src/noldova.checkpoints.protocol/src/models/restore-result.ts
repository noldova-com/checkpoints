/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";

import { RestoreCheckpointsMismatchException } from "../exceptions/restore-checkpoints-mismatch.exception.ts";
import { RestoreContentMismatchException } from "../exceptions/restore-content-mismatch.exception.ts";
import { Resources } from "../resources.ts";
import { ByteSize } from "../services/byte-size.ts";
import { WireForm } from "../services/wire-form.ts";
import { Checkpoint } from "./checkpoint.ts";
import { FilesNotPutBack } from "./files-not-put-back.ts";
import { RestorePlan } from "./restore-plan.ts";
import { RestoreOutcome } from "./restore-outcome.ts";

export class RestoreResult {
  private static readonly FIELDS: readonly string[] = [
    Resources.outcomeField, Resources.beforeField, Resources.recoveredField, Resources.contentSizeField, Resources.contentLimitField, Resources.undoField,
    Resources.notPutBackField
  ];
  public readonly before: Checkpoint | null;
  public readonly contentLimit: number | null;
  public readonly contentSize: number | null;
  public readonly notPutBack: readonly FilesNotPutBack[];
  public readonly outcome: RestoreOutcome;
  public readonly recovered: Checkpoint | null;
  public readonly undo: RestorePlan | null;

  public constructor(
    outcome: RestoreOutcome, before: Checkpoint | null, recovered: Checkpoint | null, contentSize: number | null = null, contentLimit: number | null = null,
    undo: RestorePlan | null = null, notPutBack: readonly FilesNotPutBack[] = []) {
    if ((!Object.isNull(before)) !== (outcome.isRestored || outcome === RestoreOutcome.RolledBack) || (!Object.isNull(recovered) || !Object.isNull(undo)) && !outcome.isRestored)
      throw new RestoreCheckpointsMismatchException(outcome);
    const contents = [contentSize, contentLimit];
    if (contents.some(t => (!Object.isNull(t)) !== (outcome === RestoreOutcome.TooLarge)))
      throw new RestoreContentMismatchException(outcome);
    for (const size of contents)
      if (!Object.isNull(size))
        ByteSize.check(size);

    this.before = before;
    this.contentLimit = contentLimit;
    this.contentSize = contentSize;
    this.notPutBack = [...notPutBack];
    this.outcome = outcome;
    this.recovered = recovered;
    this.undo = undo;
  }

  public static fromJson(value: unknown): RestoreResult {
    const reader = WireForm.read(value, Resources.restoreResultModel, RestoreResult.FIELDS);
    const before = reader.readValue(Resources.beforeField);
    const recovered = reader.readValue(Resources.recoveredField);
    const undo = reader.hasField(Resources.undoField) ? reader.readValue(Resources.undoField) : null;
    return new RestoreResult(
      RestoreOutcome.fromJson(reader.readValue(Resources.outcomeField)),
      Object.isNull(before) ? null : Checkpoint.fromJson(before),
      Object.isNull(recovered) ? null : Checkpoint.fromJson(recovered),
      WireForm.readNullableNumber(reader, Resources.contentSizeField), WireForm.readNullableNumber(reader, Resources.contentLimitField),
      Object.isNull(undo) ? null : RestorePlan.fromJson(undo),
      reader.hasField(Resources.notPutBackField) ? WireForm.readArray(reader, Resources.notPutBackField).map(t => FilesNotPutBack.fromJson(t)) : []);
  }

  // The undo comes only when the request asked for it, and what wasn't put back only when there is some, so a caller from before
  // they were added still reads every other result.
  public toJson(): JsonObject {
    const json: JsonObject = {
      [Resources.outcomeField]: this.outcome.toJson(),
      [Resources.beforeField]: Object.isNull(this.before) ? null : this.before.toJson(),
      [Resources.recoveredField]: Object.isNull(this.recovered) ? null : this.recovered.toJson(),
      [Resources.contentSizeField]: this.contentSize,
      [Resources.contentLimitField]: this.contentLimit
    };
    return {
      ...json,
      ...(Object.isNull(this.undo) ? {} : { [Resources.undoField]: this.undo.toJson() }),
      ...(this.notPutBack.length === 0 ? {} : { [Resources.notPutBackField]: this.notPutBack.map(t => t.toJson()) })
    };
  }
}
