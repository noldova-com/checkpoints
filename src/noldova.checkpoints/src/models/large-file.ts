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
import type { WalkedEntry } from "./walked-entry.ts";

export class LargeFile {
  private static readonly FIELDS: readonly string[] = [
    Resources.pathField, Resources.sizeField, Resources.modifiedField, Resources.changedField, Resources.fileIdField
  ];
  public readonly path: string;
  public readonly size: number;
  public readonly modified: bigint;
  public readonly changed: bigint;
  public readonly fileId: string;

  public constructor(path: string, size: number, modified: bigint, changed: bigint, fileId: string) {
    this.path = path;
    this.size = size;
    this.modified = modified;
    this.changed = changed;
    this.fileId = fileId;
  }

  public static of(entry: WalkedEntry): LargeFile {
    return new LargeFile(entry.path, entry.size, entry.modified, entry.changed, entry.fileId);
  }

  public static fromJson(value: unknown): LargeFile {
    const reader = StoreFormat.read(value, Resources.largeFileModel, LargeFile.FIELDS);
    const size = Number(BigInt(reader.readString(Resources.sizeField)));
    return new LargeFile(reader.readString(Resources.pathField), size, BigInt(reader.readString(Resources.modifiedField)),
      BigInt(reader.readString(Resources.changedField)), reader.readString(Resources.fileIdField));
  }

  public isSameAs(other: LargeFile): boolean {
    return this.size === other.size &&
      this.modified === other.modified &&
      this.changed === other.changed &&
      this.fileId === other.fileId;
  }

  public isSettledBefore(time: bigint): boolean {
    return this.modified < time && this.changed < time;
  }

  public toJson(): JsonObject {
    return {
      [Resources.pathField]: this.path,
      [Resources.sizeField]: String(this.size),
      [Resources.modifiedField]: String(this.modified),
      [Resources.changedField]: String(this.changed),
      [Resources.fileIdField]: this.fileId
    };
  }
}
