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
import { FilesNotPutBack } from "./files-not-put-back.ts";

export class FilesNotPutBackEvent {
  public static readonly event: string = Resources.filesNotPutBackEvent;
  private static readonly FIELDS: readonly string[] = [Resources.identityField, Resources.notPutBackField];
  public readonly identity: string;
  public readonly notPutBack: readonly FilesNotPutBack[];

  public constructor(identity: string, notPutBack: readonly FilesNotPutBack[]) {
    FolderIdentity.check(identity);

    this.identity = identity;
    this.notPutBack = [...notPutBack];
  }

  public static fromJson(value: unknown): FilesNotPutBackEvent {
    const reader = WireForm.read(value, Resources.filesNotPutBackEventModel, FilesNotPutBackEvent.FIELDS);
    return new FilesNotPutBackEvent(reader.readString(Resources.identityField),
      WireForm.readArray(reader, Resources.notPutBackField).map(t => FilesNotPutBack.fromJson(t)));
  }

  public toJson(): JsonObject {
    return { [Resources.identityField]: this.identity, [Resources.notPutBackField]: this.notPutBack.map(t => t.toJson()) };
  }
}
