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
  private static readonly FIELDS: readonly string[] = [Resources.pathField, Resources.sizeField, Resources.modifiedField];
  public readonly path: string;
  public readonly size: number;
  public readonly modified: bigint;

  public constructor(path: string, size: number, modified: bigint) {
    this.path = path;
    this.size = size;
    this.modified = modified;
  }

  public static of(entry: WalkedEntry): LargeFile {
    return new LargeFile(entry.path, entry.size, entry.modified);
  }

  public static fromJson(value: unknown): LargeFile {
    const reader = StoreFormat.read(value, Resources.largeFileModel, LargeFile.FIELDS);
    const size = Number(BigInt(reader.readString(Resources.sizeField)));
    return new LargeFile(reader.readString(Resources.pathField), size, BigInt(reader.readString(Resources.modifiedField)));
  }

  public isSameAs(other: LargeFile): boolean {
    return this.size === other.size && this.modified === other.modified;
  }

  public toJson(): JsonObject {
    return { [Resources.pathField]: this.path, [Resources.sizeField]: String(this.size), [Resources.modifiedField]: String(this.modified) };
  }
}
