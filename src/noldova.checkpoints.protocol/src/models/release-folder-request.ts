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

// Asks the module to let go of what it runs for a folder the app no longer uses, its watch and Git's readers, and keeps the
// folder's checkpoints; the folder's next capture starts them again.
export class ReleaseFolderRequest {
  public static readonly method: string = Resources.releaseFolderMethod;
  private static readonly FIELDS: readonly string[] = [Resources.folderField];
  public readonly folder: FolderReference;

  public constructor(folder: FolderReference) {
    this.folder = folder;
  }

  public static fromJson(value: unknown): ReleaseFolderRequest {
    const reader = WireForm.read(value, Resources.releaseFolderRequestModel, ReleaseFolderRequest.FIELDS);
    return new ReleaseFolderRequest(FolderReference.fromJson(reader.readValue(Resources.folderField)));
  }

  public toJson(): JsonObject {
    return { [Resources.folderField]: this.folder.toJson() };
  }
}
