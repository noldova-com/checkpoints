/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import { InvalidRelativePathException } from "../exceptions/invalid-relative-path.exception.ts";
import { Resources } from "../resources.ts";
import { RelativePath } from "../services/relative-path.ts";
import { WireForm } from "../services/wire-form.ts";
import { FilesNotPutBack } from "./files-not-put-back.ts";
import { FinishRestoreOutcome } from "./finish-restore-outcome.ts";

export class FinishRestoreResult {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.pathsField, Resources.notPutBackField];
  public readonly notPutBack: readonly FilesNotPutBack[];
  public readonly outcome: FinishRestoreOutcome;
  public readonly paths: readonly string[];

  public constructor(outcome: FinishRestoreOutcome, paths: readonly string[], notPutBack: readonly FilesNotPutBack[]) {
    for (const path of paths)
      if (!RelativePath.isValid(path))
        throw new InvalidRelativePathException(path);

    this.notPutBack = [...notPutBack];
    this.outcome = outcome;
    this.paths = [...paths];
  }

  public static fromJson(value: unknown): FinishRestoreResult {
    const reader = WireForm.read(value, Resources.finishRestoreResultModel, FinishRestoreResult.FIELDS);
    return new FinishRestoreResult(FinishRestoreOutcome.fromJson(reader.readValue(Resources.outcomeField)), reader.readStringArray(Resources.pathsField),
      WireForm.readArray(reader, Resources.notPutBackField).map(t => FilesNotPutBack.fromJson(t)));
  }

  public toJson(): JsonObject {
    return { [Resources.outcomeField]: this.outcome.toJson(), [Resources.pathsField]: [...this.paths], [Resources.notPutBackField]: this.notPutBack.map(t => t.toJson()) };
  }
}
