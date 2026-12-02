/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import { CompareChangesMismatchException } from "../exceptions/compare-changes-mismatch.exception.ts";
import { Resources } from "../resources.ts";
import { WireForm } from "../services/wire-form.ts";
import { Change } from "./change.ts";
import { CompareMethod } from "./compare-method.ts";
import { CompareOutcome } from "./compare-outcome.ts";

export class CompareResult {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.changesField, Resources.methodField];
  public readonly changes: readonly Change[];
  public readonly method: CompareMethod;
  public readonly outcome: CompareOutcome;

  public constructor(outcome: CompareOutcome, changes: readonly Change[], method: CompareMethod = CompareMethod.Walk) {
    if (!outcome.isCompared && changes.length > 0)
      throw new CompareChangesMismatchException(outcome);

    this.changes = [...changes];
    this.method = method;
    this.outcome = outcome;
  }

  public static fromJson(value: unknown): CompareResult {
    const reader = WireForm.read(value, Resources.compareResultModel, CompareResult.FIELDS);
    // A module from before the method was added doesn't send it, and it always walked.
    const method = reader.hasField(Resources.methodField) ? CompareMethod.fromJson(reader.readValue(Resources.methodField)) : CompareMethod.Walk;
    return new CompareResult(CompareOutcome.fromJson(reader.readValue(Resources.outcomeField)), WireForm.readArray(reader, Resources.changesField).map(t => Change.fromJson(t)), method);
  }

  public toJson(): JsonObject {
    return { [Resources.outcomeField]: this.outcome.toJson(), [Resources.changesField]: this.changes.map(t => t.toJson()), [Resources.methodField]: this.method.toJson() };
  }
}
