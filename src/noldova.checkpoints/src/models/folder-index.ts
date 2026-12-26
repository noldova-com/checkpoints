/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";

import { Resources } from "../resources.ts";
import { RelativePath } from "../services/relative-path.ts";
import { StoreFormat } from "../services/store-format.ts";
import type { DeviceChange } from "./device-change.ts";
import { IndexEntry } from "./index-entry.ts";
import type { WalkedEntry } from "./walked-entry.ts";

export class FolderIndex {
  public static readonly Empty: FolderIndex = new FolderIndex(0n, [], null);

  private static readonly FIELDS: readonly string[] = [Resources.formatVersionField, Resources.startField, Resources.checkpointField, Resources.entriesField];
  private static readonly VERSION_1_FIELDS: readonly string[] = FolderIndex.FIELDS.filter(t => t !== Resources.checkpointField);
  private readonly byPath: ReadonlyMap<string, IndexEntry>;

  public readonly checkpoint: string | null;
  public readonly entries: readonly IndexEntry[];
  public readonly start: bigint;

  public constructor(start: bigint, entries: readonly IndexEntry[], checkpoint: string | null) {
    this.byPath = new Map(entries.map(t => [t.path, t]));
    this.checkpoint = checkpoint;
    this.entries = [...entries];
    this.start = start;
  }

  // An index that holds a file as well as paths under it, as version 0.0.27 could write, reads without that file
  // and as naming no checkpoint, so the next capture writes its whole tree again.
  public static fromJson(value: unknown): FolderIndex {
    // The reader narrows the whole value it is given, every entry's every field, so it checks the index with its entries
    // set aside, and each entry checks itself.
    const fields: ReadonlyMap<string, unknown> = Object.isPlainObject(value) ? new Map(Object.entries(value)) : new Map();
    const entries = fields.get(Resources.entriesField);
    const items: readonly unknown[] | null = Array.isArray(entries) ? entries : null;
    const head = Object.isNull(items) ? value : Object.fromEntries([...fields, [Resources.entriesField, []]]);
    const version = StoreFormat.readVersion(StoreFormat.read(head, Resources.folderIndexModel, FolderIndex.FIELDS),
      [Resources.formatVersion, Resources.folderIndexFormatVersion]);
    const reader = StoreFormat.read(head, Resources.folderIndexModel, version === Resources.formatVersion ? FolderIndex.VERSION_1_FIELDS : FolderIndex.FIELDS);
    const read = (items ?? StoreFormat.readArray(reader, Resources.entriesField)).map(t => IndexEntry.fromJson(t));
    const checkpoint = version === Resources.formatVersion ? null : reader.readNullableString(Resources.checkpointField);
    const folders = RelativePath.foldersAbove(read.map(t => t.path));
    const kept = read.filter(t => !folders.has(t.path));
    return new FolderIndex(BigInt(reader.readString(Resources.startField)), kept, kept.length === read.length ? checkpoint : null);
  }

  // The entries an index written after this one keeps: an entry carried unread from this index that was within two seconds
  // of its start is smudged, as Git smudges a racily clean entry, so its file is still read again, and the later index takes
  // its own start, so no file it read is read again once it settles.
  public carry(entries: readonly IndexEntry[]): readonly IndexEntry[] {
    const racyFrom = this.start - Resources.racyWindowNanoseconds;
    return entries.map(t => this.byPath.get(t.path) === t && t.isRacy(racyFrom) ? t.smudged() : t);
  }

  public find(path: string): IndexEntry | null {
    return this.byPath.get(path) ?? null;
  }

  public findUnchanged(entry: WalkedEntry): IndexEntry | null {
    const known = this.byPath.get(entry.path);
    return !Object.isUndefined(known) && known.matches(entry, this.start - Resources.racyWindowNanoseconds) ? known : null;
  }

  public onDevice(change: DeviceChange): FolderIndex {
    return new FolderIndex(this.start, this.entries.map(t => t.onDevice(change)), this.checkpoint);
  }

  public toJson(): JsonObject {
    return {
      [Resources.formatVersionField]: Resources.folderIndexFormatVersion,
      [Resources.startField]: String(this.start),
      [Resources.checkpointField]: this.checkpoint,
      [Resources.entriesField]: this.entries.map(t => t.toJson())
    };
  }
}
