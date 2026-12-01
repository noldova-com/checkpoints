/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JsonObject } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { StoreFormat } from "../services/store-format.ts";

export class IgnoreRecord {
  private static readonly FIELDS: readonly string[] = [Resources.ignoresCaseField, Resources.repositoryFoldersField, Resources.pathsField];
  private static readonly VERSION_4_FIELDS: readonly string[] = IgnoreRecord.FIELDS.filter(t => t !== Resources.pathsField);
  public readonly ignoresCase: boolean;
  public readonly paths: readonly string[] | null;
  public readonly repositoryFolders: readonly string[];

  public constructor(ignoresCase: boolean, repositoryFolders: readonly string[], paths: readonly string[] | null = null) {
    this.ignoresCase = ignoresCase;
    this.paths = Object.isNull(paths) ? null : [...paths];
    this.repositoryFolders = [...repositoryFolders];
  }

  public static fromJson(value: unknown, version: number): IgnoreRecord {
    const hasPaths = version === Resources.checkpointFormatVersion;
    const reader = StoreFormat.read(value, Resources.ignoreRecordModel, hasPaths ? IgnoreRecord.FIELDS : IgnoreRecord.VERSION_4_FIELDS);
    const paths = hasPaths && !Object.isNull(reader.readValue(Resources.pathsField)) ? reader.readStringArray(Resources.pathsField) : null;
    return new IgnoreRecord(reader.readBoolean(Resources.ignoresCaseField), reader.readStringArray(Resources.repositoryFoldersField), paths);
  }

  public toJson(): JsonObject {
    return {
      [Resources.ignoresCaseField]: this.ignoresCase,
      [Resources.repositoryFoldersField]: [...this.repositoryFolders],
      [Resources.pathsField]: Object.isNull(this.paths) ? null : [...this.paths]
    };
  }
}
