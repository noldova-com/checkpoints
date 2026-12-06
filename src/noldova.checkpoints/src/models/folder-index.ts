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
import { StoreFormat } from "../services/store-format.ts";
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
    return new FolderIndex(BigInt(reader.readString(Resources.startField)), (items ?? StoreFormat.readArray(reader, Resources.entriesField)).map(t => IndexEntry.fromJson(t)),
      version === Resources.formatVersion ? null : reader.readNullableString(Resources.checkpointField));
  }

  public find(path: string): IndexEntry | null {
    return this.byPath.get(path) ?? null;
  }

  public findUnchanged(entry: WalkedEntry): IndexEntry | null {
    const known = this.byPath.get(entry.path);
    return !Object.isUndefined(known) && known.matches(entry, this.start - Resources.racyWindowNanoseconds) ? known : null;
  }

  // The start an index written at `start` with these entries takes: that start, or an earlier one where an entry carried
  // unread from this index was racy here, so it stays racy and its file is read again; an index written after a watched
  // walk or a capture of given paths otherwise takes its own start, so a file it read isn't read again once it settles.
  public startFor(entries: readonly IndexEntry[], start: bigint): bigint {
    const racyFrom = this.start - Resources.racyWindowNanoseconds;
    let taken = start;
    for (const entry of entries) {
      const latest = entry.modified > entry.changed ? entry.modified : entry.changed;
      if (this.byPath.get(entry.path) === entry && latest >= racyFrom && latest + Resources.racyWindowNanoseconds < taken)
        taken = latest + Resources.racyWindowNanoseconds;
    }
    return taken;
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
