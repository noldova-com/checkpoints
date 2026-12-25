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
import type { DeviceChange } from "./device-change.ts";
import { EntryKind } from "./entry-kind.ts";
import type { WalkedEntry } from "./walked-entry.ts";

export class IndexEntry {
  private static readonly FIELDS: readonly string[] = [
    Resources.pathField, Resources.kindField, Resources.sizeField, Resources.modifiedField, Resources.changedField, Resources.fileIdField,
    Resources.objectIdField
  ];

  public readonly changed: bigint;
  public readonly fileId: string;
  public readonly kind: EntryKind;
  public readonly modified: bigint;
  public readonly objectId: string;
  public readonly path: string;
  public readonly size: number;

  public constructor(path: string, kind: EntryKind, size: number, modified: bigint, changed: bigint, fileId: string, objectId: string) {
    this.changed = changed;
    this.fileId = fileId;
    this.kind = kind;
    this.modified = modified;
    this.objectId = objectId;
    this.path = path;
    this.size = size;
  }

  public static fromJson(value: unknown): IndexEntry {
    return IndexEntry.readWritten(value) ?? IndexEntry.readChecked(value);
  }

  private static readChecked(value: unknown): IndexEntry {
    const reader = StoreFormat.read(value, Resources.indexEntryModel, IndexEntry.FIELDS);
    return new IndexEntry(
      reader.readString(Resources.pathField),
      EntryKind.fromJson(reader.readValue(Resources.kindField)),
      Number(BigInt(reader.readString(Resources.sizeField))),
      BigInt(reader.readString(Resources.modifiedField)),
      BigInt(reader.readString(Resources.changedField)),
      reader.readString(Resources.fileIdField),
      reader.readString(Resources.objectIdField));
  }

  private static readWritten(value: unknown): IndexEntry | null {
    if (!Object.isPlainObject(value))
      return null;
    const fields: ReadonlyMap<string, unknown> = new Map(Object.entries(value));
    const path = fields.get(Resources.pathField);
    const size = fields.get(Resources.sizeField);
    const modified = fields.get(Resources.modifiedField);
    const changed = fields.get(Resources.changedField);
    const fileId = fields.get(Resources.fileIdField);
    const objectId = fields.get(Resources.objectIdField);
    if (fields.size !== IndexEntry.FIELDS.length || !fields.has(Resources.kindField) || !Object.isString(path) || !Object.isString(size) ||
      !Object.isString(modified) || !Object.isString(changed) || !Object.isString(fileId) || !Object.isString(objectId))
      return null;
    return new IndexEntry(path, EntryKind.fromJson(fields.get(Resources.kindField)), Number(BigInt(size)), BigInt(modified), BigInt(changed), fileId, objectId);
  }

  public static of(entry: WalkedEntry, objectId: string): IndexEntry {
    return new IndexEntry(entry.path, entry.kind, entry.size, entry.modified, entry.changed, entry.fileId, objectId);
  }

  public onDevice(change: DeviceChange): IndexEntry {
    return new IndexEntry(this.path, this.kind, this.size, this.modified, this.changed, change.apply(this.fileId), this.objectId);
  }

  public isRacy(racyFrom: bigint): boolean {
    return this.modified >= racyFrom || this.changed >= racyFrom;
  }

  public matches(entry: WalkedEntry, racyFrom: bigint): boolean {
    return entry.kind === this.kind && entry.size === this.size && entry.modified === this.modified && entry.changed === this.changed &&
      entry.fileId === this.fileId && !this.isRacy(racyFrom);
  }

  // The entry with a change time no file has, so it never matches its file again and the next walk that meets the file reads it.
  public smudged(): IndexEntry {
    return new IndexEntry(this.path, this.kind, this.size, this.modified, Resources.smudgedChangeTime, this.fileId, this.objectId);
  }

  public toJson(): JsonObject {
    return {
      [Resources.pathField]: this.path,
      [Resources.kindField]: this.kind.toJson(),
      [Resources.sizeField]: String(this.size),
      [Resources.modifiedField]: String(this.modified),
      [Resources.changedField]: String(this.changed),
      [Resources.fileIdField]: this.fileId,
      [Resources.objectIdField]: this.objectId
    };
  }
}
