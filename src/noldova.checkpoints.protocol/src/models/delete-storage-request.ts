/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { FolderIdentity } from "../services/folder-identity.ts";
import { WireForm } from "../services/wire-form.ts";

// Names the checkpoints to delete by identity alone, without the folder's path, so the module can't reach the folder.
export class DeleteStorageRequest {
  public static readonly method: string = Resources.deleteStorageMethod;
  private static readonly FIELDS: readonly string[] = [Resources.identityField];
  public readonly identity: string;

  public constructor(identity: string) {
    FolderIdentity.check(identity);

    this.identity = identity;
  }

  public static fromJson(value: unknown): DeleteStorageRequest {
    const reader = WireForm.read(value, Resources.deleteStorageRequestModel, DeleteStorageRequest.FIELDS);
    return new DeleteStorageRequest(reader.readString(Resources.identityField));
  }

  public toJson(): JsonObject {
    return { [Resources.identityField]: this.identity };
  }
}
