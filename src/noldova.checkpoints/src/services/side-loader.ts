/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import { UnreadPath, UnreadReason, type CaptureMode } from "@noldova/checkpoints.protocol";

import { StoreObjectMissingException } from "../exceptions/store-object-missing.exception.ts";
import { StoreObjectNotABlobException } from "../exceptions/store-object-not-a-blob.exception.ts";
import { CheckpointRecord } from "../models/checkpoint-record.ts";
import { FolderFile } from "../models/folder-file.ts";
import { FolderIndex } from "../models/folder-index.ts";
import type { FolderStore } from "../models/folder-store.ts";
import { IgnoreFile } from "../models/ignore-file.ts";
import { IgnoreRules } from "../models/ignore-rules.ts";
import { IndexEntry } from "../models/index-entry.ts";
import { LargeFile } from "../models/large-file.ts";
import { LoadedCheckpoint } from "../models/loaded-checkpoint.ts";
import { SideListing } from "../models/side-listing.ts";
import type { StoredObject } from "../models/stored-object.ts";
import { WalkRead } from "../models/walk-read.ts";
import type { WalkResult } from "../models/walk-result.ts";
import { WalkedListing } from "../models/walked-listing.ts";
import { Resources } from "../resources.ts";
import type { CommandDeadline } from "./command-deadline.ts";
import type { EntryReader } from "./entry.reader.ts";
import { FolderLimit } from "./folder-limit.ts";
import type { FolderWalker } from "./folder-walker.ts";
import { InputWriter } from "./input-writer.ts";
import type { ObjectReader } from "./object.reader.ts";
import { RestoreScope } from "./restore-scope.ts";
import { StoreFile } from "./store-file.ts";
import type { TreeLister } from "./tree-lister.ts";

export class SideLoader {
  private readonly limit: FolderLimit;
  private readonly objects: ObjectReader;
  private readonly reader: EntryReader;
  private readonly trees: TreeLister;
  private readonly walker: FolderWalker;

  public constructor(objects: ObjectReader, trees: TreeLister, walker: FolderWalker, reader: EntryReader, limit: FolderLimit = new FolderLimit()) {
    this.limit = limit;
    this.objects = objects;
    this.reader = reader;
    this.trees = trees;
    this.walker = walker;
  }

  public async loadCheckpointAsync(store: FolderStore, id: string, signal: AbortSignal, paths: readonly string[] | null = null): Promise<LoadedCheckpoint | null> {
    const record = await this.readRecordAsync(store, id, signal);
    return Object.isNull(record) ? null : new LoadedCheckpoint(record, await this.listCheckpointAsync(store, record, signal, paths));
  }

  public async readRecordAsync(store: FolderStore, id: string, signal: AbortSignal): Promise<CheckpointRecord | null> {
    const reference = `${Resources.checkpointReferencePrefix}${id}`;
    const found = await this.objects.readOneAsync(store, Resources.formatRevisionPath(reference, Resources.checkpointFile), Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, signal);
    return found.isBlob ? StoreFile.parse(Resources.checkpointFile, found.head.toString(Resources.utf8Encoding), t => CheckpointRecord.fromJson(t)) : null;
  }

  public async listCheckpointAsync(store: FolderStore, record: CheckpointRecord, signal: AbortSignal, paths: readonly string[] | null): Promise<SideListing> {
    const tree = await this.trees.listAsync(store, `${Resources.checkpointReferencePrefix}${record.checkpoint.id}`, signal, paths);
    const rules = await this.readRulesAsync(store, record, tree.rules, signal);
    return new SideListing(tree.files, record.emptyFolders, record.checkpoint.unreadPaths, rules, tree.folders, record.largeFiles);
  }

  public async listChangedAsync(store: FolderStore, from: string, to: string, signal: AbortSignal): Promise<readonly string[]> {
    return await this.trees.listChangedAsync(store, `${Resources.checkpointReferencePrefix}${from}`, `${Resources.checkpointReferencePrefix}${to}`, signal);
  }

  public async loadFolderWalkAsync(
    store: FolderStore, folder: string, mode: CaptureMode, signal: AbortSignal, paths: readonly string[] | null = null): Promise<WalkedListing | null> {
    const walk = await this.walker.walkAsync(folder, mode, signal, paths);
    if (Object.isNull(walk))
      return null;
    const read = await this.readWalkAsync(store, folder, walk, signal);
    return new WalkedListing(new SideListing(read.files, walk.emptyFolders, read.unreadPaths, walk.rules, [], read.largeFiles), walk);
  }

  // The folder now at the given paths and, everywhere else, as the base checkpoint had it, for a folder a watch saw change
  // nowhere else since that checkpoint; the base's rules hold, as no ignore file changed.
  public async loadFolderSinceAsync(
    store: FolderStore, folder: string, mode: CaptureMode, signal: AbortSignal, paths: readonly string[], base: LoadedCheckpoint): Promise<WalkedListing | null> {
    const walk = await this.walker.walkAsync(folder, mode, signal, paths);
    if (Object.isNull(walk))
      return null;
    const read = await this.readWalkAsync(store, folder, walk, signal);
    const scope = new RestoreScope(paths);
    return new WalkedListing(new SideListing(read.files, [...walk.emptyFolders.filter(t => scope.includes(t)), ...base.record.emptyFolders.filter(t => !scope.includes(t))],
      [...read.unreadPaths.filter(t => scope.includes(t.path)), ...base.record.checkpoint.unreadPaths.filter(t => !scope.includes(t.path))],
      base.listing.rules, [], [...read.largeFiles.filter(t => scope.includes(t.path)), ...base.record.largeFiles.filter(t => !scope.includes(t.path))]), walk);
  }

  private async readWalkAsync(store: FolderStore, folder: string, walk: WalkResult, signal: AbortSignal): Promise<WalkRead> {
    const index = await StoreFile.readAsync(store.indexFile, t => FolderIndex.fromJson(t)) ?? FolderIndex.Empty;
    return await this.limit.runAsync(folder, signal, deadline => this.readEntriesAsync(index, walk, deadline));
  }

  // Each entry and each part of a file read start the limit again, so a large file takes as long as it needs.
  private async readEntriesAsync(index: FolderIndex, walk: WalkResult, deadline: CommandDeadline): Promise<WalkRead> {
    const files = new Map<string, FolderFile>();
    const unreadPaths: UnreadPath[] = [...walk.unreadPaths];
    const largeFiles: LargeFile[] = [];
    const discarded = InputWriter.discarding(() => deadline.restart());
    for (const entry of walk.entries) {
      deadline.signal.throwIfAborted();
      deadline.restart();
      if (entry.isTooLarge) {
        unreadPaths.push(new UnreadPath(entry.path, UnreadReason.TooLarge, null));
        largeFiles.push(LargeFile.of(entry));
        continue;
      }
      const known = index.findUnchanged(entry);
      const read = Object.isNull(known) ? await this.reader.readAsync(discarded, entry) : IndexEntry.of(entry, known.objectId);
      if (read instanceof IndexEntry)
        files.set(entry.path, new FolderFile(read.kind, read.objectId, entry.location, read.size, read.fileId));
      if (read instanceof UnreadPath)
        unreadPaths.push(read);
    }
    discarded.end();
    return new WalkRead(files, unreadPaths, largeFiles);
  }

  private async readRulesAsync(store: FolderStore, record: CheckpointRecord, ruleObjects: ReadonlyMap<string, string>, signal: AbortSignal): Promise<IgnoreRules | null> {
    if (Object.isNull(record.ignoreRules))
      return null;

    const rules = new IgnoreRules(record.ignoreRules.ignoresCase, record.ignoreRules.paths);
    for (const folder of record.ignoreRules.repositoryFolders)
      rules.addRepositoryFolder(folder);
    const contents = await this.objects.readAsync(store, [...ruleObjects.values()], Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, signal);
    for (const [folder, objectId] of ruleObjects)
      rules.addFile(new IgnoreFile(folder, SideLoader.ruleContentOf(objectId, contents.get(objectId)), rules.ignoresCase));
    return rules;
  }

  private static ruleContentOf(objectId: string, found: StoredObject): Buffer {
    if (found.type === Resources.missingType)
      throw new StoreObjectMissingException(objectId);
    if (!found.isBlob)
      throw new StoreObjectNotABlobException(objectId, Resources.formatObjectHeader(objectId, found.type, found.size));
    return found.head;
  }
}
