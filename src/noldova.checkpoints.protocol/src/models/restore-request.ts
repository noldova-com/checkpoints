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
import { FolderReference } from "./folder-reference.ts";
import { RestorePlan } from "./restore-plan.ts";

export class RestoreRequest {
  public static readonly method: string = Resources.restoreMethod;
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.planField, Resources.withUndoField];
  public readonly folder: FolderReference;
  public readonly plan: RestorePlan;
  public readonly withUndo: boolean;

  public constructor(folder: FolderReference, plan: RestorePlan, withUndo: boolean = false) {
    this.folder = folder;
    this.plan = plan;
    this.withUndo = withUndo;
  }

  public static fromJson(value: unknown): RestoreRequest {
    const reader = WireForm.read(value, Resources.restoreRequestModel, RestoreRequest.FIELDS);
    return new RestoreRequest(FolderReference.fromJson(reader.readValue(Resources.folderField)), RestorePlan.fromJson(reader.readValue(Resources.planField)),
      reader.hasField(Resources.withUndoField) && reader.readBoolean(Resources.withUndoField));
  }

  // The undo is asked for only when wanted, so a module from before it was added still takes every other request.
  public toJson(): JsonObject {
    const json: JsonObject = { [Resources.folderField]: this.folder.toJson(), [Resources.planField]: this.plan.toJson() };
    return this.withUndo ? { ...json, [Resources.withUndoField]: true } : json;
  }
}
