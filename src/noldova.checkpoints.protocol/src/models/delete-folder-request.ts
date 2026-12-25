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

export class DeleteFolderRequest {
  public static readonly method: string = Resources.deleteFolderMethod;
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.givesUpRestoreField];
  public readonly folder: FolderReference;
  public readonly givesUpRestore: boolean;

  public constructor(folder: FolderReference, givesUpRestore: boolean = false) {
    this.folder = folder;
    this.givesUpRestore = givesUpRestore;
  }

  public static fromJson(value: unknown): DeleteFolderRequest {
    const reader = WireForm.read(value, Resources.deleteFolderRequestModel, DeleteFolderRequest.FIELDS);
    return new DeleteFolderRequest(FolderReference.fromJson(reader.readValue(Resources.folderField)),
      reader.hasField(Resources.givesUpRestoreField) && reader.readBoolean(Resources.givesUpRestoreField));
  }

  // The choice comes only when it is made, so a module from before it was added still reads every other request.
  public toJson(): JsonObject {
    return { [Resources.folderField]: this.folder.toJson(), ...(this.givesUpRestore ? { [Resources.givesUpRestoreField]: true } : {}) };
  }
}
