/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { WireForm } from "../services/wire-form.ts";
import { DeleteFolderOutcome } from "./delete-folder-outcome.ts";
import { FilesNotPutBack } from "./files-not-put-back.ts";

export class DeleteFolderResult {
  private static readonly FIELDS: readonly string[] = [Resources.outcomeField, Resources.notPutBackField, Resources.leftFoldersField];
  public readonly leftFolders: readonly string[];
  public readonly notPutBack: readonly FilesNotPutBack[];
  public readonly outcome: DeleteFolderOutcome;

  public constructor(outcome: DeleteFolderOutcome, notPutBack: readonly FilesNotPutBack[] = [], leftFolders: readonly string[] = []) {
    this.leftFolders = [...leftFolders];
    this.notPutBack = [...notPutBack];
    this.outcome = outcome;
  }

  public static fromJson(value: unknown): DeleteFolderResult {
    const reader = WireForm.read(value, Resources.deleteFolderResultModel, DeleteFolderResult.FIELDS);
    return new DeleteFolderResult(DeleteFolderOutcome.fromJson(reader.readValue(Resources.outcomeField)),
      reader.hasField(Resources.notPutBackField) ? WireForm.readArray(reader, Resources.notPutBackField).map(t => FilesNotPutBack.fromJson(t)) : [],
      reader.hasField(Resources.leftFoldersField) ? reader.readStringArray(Resources.leftFoldersField) : []);
  }

  // What wasn't put back and the folders left come only when there are some, so a caller from before they were added still reads every other result.
  public toJson(): JsonObject {
    return {
      [Resources.outcomeField]: this.outcome.toJson(),
      ...(this.notPutBack.length === 0 ? {} : { [Resources.notPutBackField]: this.notPutBack.map(t => t.toJson()) }),
      ...(this.leftFolders.length === 0 ? {} : { [Resources.leftFoldersField]: [...this.leftFolders] })
    };
  }
}
