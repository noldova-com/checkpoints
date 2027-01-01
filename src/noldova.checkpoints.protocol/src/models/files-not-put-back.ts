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

export class FilesNotPutBack {
  private static readonly FIELDS: readonly string[] = [Resources.folderField, Resources.pathsField];
  public readonly folder: string;
  public readonly paths: readonly string[];

  public constructor(folder: string, paths: readonly string[]) {
    for (const path of folder === Resources.currentFolderName ? paths : [folder, ...paths])
      if (!RelativePath.isValid(path))
        throw new InvalidRelativePathException(path);

    this.folder = folder;
    this.paths = [...paths];
  }

  public static fromJson(value: unknown): FilesNotPutBack {
    const reader = WireForm.read(value, Resources.filesNotPutBackModel, FilesNotPutBack.FIELDS);
    return new FilesNotPutBack(reader.readString(Resources.folderField), reader.readStringArray(Resources.pathsField));
  }

  public toJson(): JsonObject {
    return { [Resources.folderField]: this.folder, [Resources.pathsField]: [...this.paths] };
  }
}
