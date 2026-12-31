/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";
import { CaptureMode, CaptureOutcome, CaptureResult, Checkpoint, UnreadPath, UnreadReason } from "@noldova/checkpoints.protocol";

import { CheckpointRecord } from "../models/checkpoint-record.ts";
import { EntryKind } from "../models/entry-kind.ts";
import { FolderIndex } from "../models/folder-index.ts";
import { FolderRecord } from "../models/folder-record.ts";
import type { FolderStore } from "../models/folder-store.ts";
import { IgnoreRecord } from "../models/ignore-record.ts";
import { IgnoreRules } from "../models/ignore-rules.ts";
import { IndexEntry } from "../models/index-entry.ts";
import { KeptPaths } from "../models/kept-paths.ts";
import { LargeFile } from "../models/large-file.ts";
import type { NewestCheckpoint } from "../models/newest-checkpoint.ts";
import type { PathEntry } from "../models/path-entry.ts";
import type { WalkResult } from "../models/walk-result.ts";
import type { WalkedEntry } from "../models/walked-entry.ts";
import { WatchedPaths } from "../models/watched-paths.ts";
import { WatchedWalk } from "../models/watched-walk.ts";
import { Resources } from "../resources.ts";
import type { CheckpointIdSource } from "./checkpoint-id-source.ts";
import type { CheckpointLister } from "./checkpoint-lister.ts";
import { Clock } from "./clock.ts";
import { EntryReader } from "./entry.reader.ts";
import { Failures } from "./failures.ts";
import { FastImportLeftovers } from "./fast-import-leftovers.ts";
import type { FolderLimit } from "./folder-limit.ts";
import type { FolderWalker } from "./folder-walker.ts";
import type { FolderWatch } from "./folder-watch.ts";
import type { FolderWatches } from "./folder-watches.ts";
import type { FreeSpace } from "./free-space.ts";
import { GitPath } from "./git-path.ts";
import type { GitRunner } from "./git-runner.ts";
import type { InputWriter } from "./input-writer.ts";
import { PhaseTimes } from "./phase-times.ts";
import { RelativePath } from "./relative-path.ts";
import { RestoreScope } from "./restore-scope.ts";
import type { SideLoader } from "./side-loader.ts";
import { StoreFile } from "./store-file.ts";
import type { StoreOpener } from "./store-opener.ts";
import { TreeLister } from "./tree-lister.ts";

export class CheckpointCapture {
  private readonly clock: Clock;
  private readonly git: GitRunner;
  private readonly ids: CheckpointIdSource;
  private readonly limit: FolderLimit;
  private readonly lister: CheckpointLister;
  private readonly loader: SideLoader;
  private readonly log: IModuleLog;
  private readonly opener: StoreOpener;
  private readonly reader: EntryReader;
  private readonly readFreeAsync: typeof FreeSpace.readAsync;
  private readonly trees: TreeLister;
  private readonly walker: FolderWalker;
  private readonly watches: FolderWatches;

  public constructor(
    git: GitRunner,
    opener: StoreOpener,
    walker: FolderWalker,
    lister: CheckpointLister,
    loader: SideLoader,
    ids: CheckpointIdSource,
    platform: string,
    readFreeAsync: typeof FreeSpace.readAsync,
    log: IModuleLog,
    watches: FolderWatches,
    limit: FolderLimit,
    clock: Clock = Clock.system) {
    this.clock = clock;
    this.git = git;
    this.ids = ids;
    this.limit = limit;
    this.lister = lister;
    this.loader = loader;
    this.log = log;
    this.opener = opener;
    this.reader = new EntryReader(platform);
    this.readFreeAsync = readFreeAsync;
    this.trees = new TreeLister(git);
    this.walker = walker;
    this.watches = watches;
  }

  public async captureAsync(
    store: FolderStore, folder: string, label: string | null, mode: CaptureMode, asOf: Date | null, signal: AbortSignal, paths: readonly string[] | null = null,
    times: PhaseTimes | null = null
  ): Promise<CaptureResult> {
    if (!Object.isNull(times))
      return await this.captureWatchedAsync(store, folder, label, mode, asOf, signal, paths, times);
    return await this.logTimesAsync(store, new PhaseTimes(this.clock), signal, t => this.captureWatchedAsync(store, folder, label, mode, asOf, signal, paths, t));
  }

  public async logTimesAsync(store: FolderStore, times: PhaseTimes, signal: AbortSignal, capture: (times: PhaseTimes) => Promise<CaptureResult>): Promise<CaptureResult> {
    const log = (outcome: string): void => this.log.write(Resources.formatCaptureTimes(store.identity, outcome, times.format()));
    try {
      const result = await capture(times);
      log(result.outcome.value);
      return result;
    }
    catch (error) {
      log(signal.aborted ? Resources.stoppedOutcome : Resources.formatFailedOutcome(Failures.kindOf(error)));
      throw error;
    }
  }

  // The folder's watch records from before the walk, and takes the checkpoint as its base once the index is written; it
  // starts once the store is open, as Git's fsmonitor daemon runs on the store's git dir.
  private async captureWatchedAsync(
    store: FolderStore, folder: string, label: string | null, mode: CaptureMode, asOf: Date | null, signal: AbortSignal, paths: readonly string[] | null,
    times: PhaseTimes
  ): Promise<CaptureResult> {
    if (!await this.limit.isFolderAsync(folder, signal))
      return new CaptureResult(CaptureOutcome.FolderMissing, null, null, null);
    await this.opener.openAsync(store, signal);
    times.end(Resources.openPhase);
    const isWhole = Object.isNull(paths) && Object.isNull(asOf);
    const watch = await this.watches.beginAsync(store, folder, isWhole, signal);
    try {
      const result = await this.captureTimedAsync(store, folder, label, mode, asOf, signal, paths, times, isWhole ? watch : null);
      if (!Object.isNull(result.checkpoint))
        watch?.keep(result.checkpoint.id, isWhole, mode);
      return result;
    }
    finally {
      watch?.end();
    }
  }

  private async captureTimedAsync(
    store: FolderStore, folder: string, label: string | null, mode: CaptureMode, asOf: Date | null, signal: AbortSignal, paths: readonly string[] | null,
    times: PhaseTimes, watch: FolderWatch | null
  ): Promise<CaptureResult> {
    const time = new Date(this.clock.now());
    const start = this.clock.fileTime();
    const index = await StoreFile.readAsync(store.indexFile, t => FolderIndex.fromJson(t)) ?? FolderIndex.Empty;
    times.end(Resources.indexReadPhase);
    const newest = await this.lister.findNewestCheckpointAsync(store, signal);
    const cutoff = Object.isNull(asOf) ? null : BigInt(asOf.getTime()) * Resources.nanosecondsPerMillisecond - Resources.racyWindowNanoseconds;
    // Counts what the capture would add before each walk, which reads one entry at a time and so takes minutes in a folder of
    // very many files, and answers the size once it's over the limit.
    const countAsync = async (counted: readonly string[] | null): Promise<number | null> => {
      const size = await this.walker.countAsync(folder, mode, signal, counted, t => CheckpointCapture.needsRead(t, index, cutoff), Resources.maximumCaptureContent);
      times.end(Resources.countPhase);
      return size > Resources.maximumCaptureContent ? size : null;
    };
    const since = await this.findWatchedAsync(store, mode, index, newest, watch, signal);
    const tooLargeSince = Object.isNull(since) ? null : await countAsync(since.paths);
    if (!Object.isNull(tooLargeSince))
      return CheckpointCapture.tooLarge(tooLargeSince);
    const watched = Object.isNull(since) ? null : await this.walkWatchedAsync(store, folder, mode, since, signal);
    if (!Object.isNull(since) && Object.isNull(watched))
      times.end(Resources.givenUpWalkPhase);
    const tooLarge = Object.isNull(watched) ? await countAsync(paths) : null;
    if (!Object.isNull(tooLarge))
      return CheckpointCapture.tooLarge(tooLarge);
    const walk = watched?.walk ?? await this.walker.walkAsync(folder, mode, signal, paths);
    times.end(Object.isNull(watched) ? Resources.walkPhase : Resources.watchedWalkPhase);
    if (Object.isNull(walk))
      return new CaptureResult(CaptureOutcome.FolderMissing, null, null, null);
    times.count(Resources.pathsWalkedCount, walk.entries.length);
    const walkedPaths = watched?.paths ?? paths;
    const parent = CheckpointCapture.commitOf(newest);
    const base = newest?.isOf(index.checkpoint) === true ? index.entries : null;
    const settledBefore = Object.isNull(cutoff) ? start - Resources.racyWindowNanoseconds : cutoff;
    const scope = new RestoreScope(walkedPaths);
    const isInScope = (entry: PathEntry): boolean => scope.includes(entry.path);
    const isOutOfScope = (entry: PathEntry): boolean => !scope.includes(entry.path);
    const entries = walk.entries.filter(isInScope);
    const adding = entries.reduce((sum, t) => CheckpointCapture.needsRead(t, index, cutoff) ? sum + t.size : sum, 0);
    if (adding > Resources.maximumCaptureContent)
      return CheckpointCapture.tooLarge(adding);
    const free = await this.readFreeAsync(store.folder);
    if (free < Resources.spaceMargin + adding)
      return new CaptureResult(CaptureOutcome.LowDiskSpace, null, free, Resources.spaceMargin + adding);

    const source = Object.isNull(index.checkpoint) ? parent : `${Resources.checkpointReferencePrefix}${index.checkpoint}`;
    const earlier = Object.isNull(watched) ? await this.lister.readRecordsAsync(store, Object.isNull(paths) || Object.isNull(source) ? [] : [source], signal) : [watched.base];
    const before = earlier.at(0);
    const earlierRules = before?.ignoreRules ?? null;
    const isCarried = (folderPath: string): boolean => !walk.folderIds.has(folderPath) && !scope.reports(folderPath);
    const carriedRules = Object.isUndefined(before) || Object.isNull(walk.rules) || Object.isNull(earlierRules) ? []
      : [...await this.trees.listRulesAsync(store, `${Resources.checkpointReferencePrefix}${before.checkpoint.id}`, signal)].filter(([t]) => isCarried(t));
    times.end(Resources.recordsPhase);
    const kept: IndexEntry[] = index.entries.filter(isOutOfScope);
    let files: readonly IndexEntry[] = kept;
    const earlierPaths: string[] = [];
    const unreadPaths: UnreadPath[] = [...walk.unreadPaths.filter(isInScope), ...earlier.flatMap(t => t.checkpoint.unreadPaths.filter(isOutOfScope))];
    const largeFiles: LargeFile[] = earlier.flatMap(t => t.largeFiles.filter(isOutOfScope));
    const keepEarlier = (path: string): void => {
      const earlier = index.find(path);
      if (Object.isNull(earlier))
        return;
      kept.push(earlier);
      earlierPaths.push(path);
    };
    const leftovers = new FastImportLeftovers(store);
    let left = free;
    let read = 0;
    let readBytes = 0;
    const imported = await this.importAsync(store, async input => {
      input.meterEvery(Resources.spaceCheckInterval, async written => {
        await leftovers.listOnceAsync();
        left = await this.readFreeAsync(store.folder);
        return left >= Resources.spaceMargin + Math.max(adding - written, 0);
      });
      for (const entry of entries) {
        signal.throwIfAborted();
        const known = index.findUnchanged(entry);
        if (entry.isTooLarge) {
          unreadPaths.push(new UnreadPath(entry.path, UnreadReason.TooLarge, null));
          const large = LargeFile.of(entry);
          if (large.isSettledBefore(settledBefore))
            largeFiles.push(large);
        }
        else if (!Object.isNull(known))
          kept.push(IndexEntry.of(entry, known.objectId));
        else if (CheckpointCapture.isAtOrAfter(entry, cutoff))
          keepEarlier(entry.path);
        else {
          const result = await this.reader.readAsync(input, entry);
          if (input.isStopped)
            return null;
          if (result instanceof IndexEntry) {
            read++;
            readBytes += result.size;
          }
          if (result instanceof IndexEntry && !CheckpointCapture.isAtOrAfter(result, cutoff))
            kept.push(result);
          else if (!Object.isNull(cutoff) && (Object.isNull(result) || result instanceof IndexEntry || result.reason === UnreadReason.Changing))
            keepEarlier(entry.path);
          else if (result instanceof UnreadPath)
            unreadPaths.push(result);
        }
      }
      const gone = CheckpointCapture.goneSince(index, walk, cutoff).filter(t => scope.includes(t));
      for (const path of gone)
        keepEarlier(path);

      const replaced = gone.filter(t => walk.folderTimes.has(t));
      const isInside = (path: string): boolean => replaced.some(t => path.startsWith(`${t}${Resources.relativePathSeparator}`));
      const isOutside = (entry: PathEntry): boolean => !isInside(entry.path);
      const captured = walk.emptyFolders.filter(t => scope.includes(t) && !replaced.includes(t) && !isInside(t));
      // A file outside the paths that something captured is now under became a folder, so it can't be kept as it was;
      // a path left unread for another reason than its size may have been a folder all along, so it stays unread.
      const folders = RelativePath.foldersAbove(Object.isNull(walkedPaths) ? []
        : [...[...kept, ...unreadPaths].filter(isInScope).filter(isOutside).map(t => t.path), ...captured]);
      const isStanding = (entry: PathEntry): boolean => isOutside(entry) && !folders.has(entry.path);
      files = kept.filter(isStanding);
      const unread = unreadPaths.filter(t => t.reason === UnreadReason.TooLarge ? isStanding(t) : isOutside(t));
      const taken = new Checkpoint(this.nextId(newest), time, mode, label, unread);
      const ignoreRecord = Object.isNull(walk.rules) ? null : new IgnoreRecord(walk.rules.ignoresCase,
        [...walk.rules.repositoryFolders, ...earlierRules?.repositoryFolders.filter(isCarried) ?? []], CheckpointCapture.rulePathsOf(paths, earlierRules));
      const emptyFolders = [...captured, ...earlier.flatMap(t => t.emptyFolders.filter(u => !scope.includes(u)))];
      const links = [...walk.links.filter(isInScope).filter(isOutside), ...earlier.flatMap(t => t.links.filter(isOutOfScope).filter(isStanding))];
      const record = new CheckpointRecord(taken, emptyFolders, links, ignoreRecord, earlierPaths, paths, largeFiles.filter(isStanding));
      await input.writeAsync(CheckpointCapture.formatCommit(taken, parent, files, carriedRules, base));
      for (const file of walk.rules?.files ?? [])
        await input.writeAsync(CheckpointCapture.formatInline(GitPath.ofRule(file.folderPath), file.content));
      input.stopMetering();
      await input.writeAsync(CheckpointCapture.formatInline(Resources.checkpointFile, Buffer.from(JSON.stringify(record.toJson()))));
      times.end(Resources.readPhase);
      return taken;
    }, signal);
    times.count(Resources.filesReadCount, read);
    times.count(Resources.bytesReadCount, readBytes);
    if (Object.isNull(imported)) {
      await leftovers.removeAddedAsync();
      return new CaptureResult(CaptureOutcome.LowDiskSpace, null, left, Resources.spaceMargin + adding);
    }

    times.end(Resources.commitPhase);
    const checkpoint = imported;
    await StoreFile.writeAsync(store.indexFile, new FolderIndex(start, index.carry(files), checkpoint.id).toJson());
    await CheckpointCapture.keepAsync(store, walk, walkedPaths, before?.checkpoint.mode === mode ? index.checkpoint : null, checkpoint.id);
    await StoreFile.writeAsync(store.folderFile, new FolderRecord(folder).toJson());
    times.end(Resources.indexWritePhase);
    return new CaptureResult(CaptureOutcome.Captured, checkpoint, null, null);
  }

  public async newIdAsync(store: FolderStore): Promise<string> {
    return this.nextId(await this.lister.findNewestCheckpointAsync(store, Resources.neverCancelled));
  }

  private nextId(newest: NewestCheckpoint | null): string {
    return this.ids.next(newest?.id ?? null);
  }

  public async captureMovedAsync(store: FolderStore, entries: readonly WalkedEntry[], label: string, id: string): Promise<Checkpoint | null> {
    const existing = (await this.lister.listAsync(store, Resources.neverCancelled)).find(t => t.id === id);
    if (!Object.isUndefined(existing))
      return existing;
    const time = new Date(this.clock.now());
    const parent = CheckpointCapture.commitOf(await this.lister.findNewestCheckpointAsync(store, Resources.neverCancelled));
    const kept: IndexEntry[] = [];
    const unreadPaths: UnreadPath[] = [];
    return await this.importAsync(store, async input => {
      for (const entry of entries) {
        const result = await this.reader.readAsync(input, entry);
        if (result instanceof IndexEntry)
          kept.push(result);
        if (result instanceof UnreadPath)
          unreadPaths.push(result);
      }
      const taken = new Checkpoint(id, time, CaptureMode.EveryFile, label, unreadPaths);
      await input.writeAsync(CheckpointCapture.formatCommit(taken, parent, kept));
      await input.writeAsync(CheckpointCapture.formatInline(Resources.checkpointFile, Buffer.from(JSON.stringify(new CheckpointRecord(taken, [], [], null).toJson()))));
      return taken;
    }, Resources.neverCancelled);
  }

  // A whole capture with a live watch whose base is the index's checkpoint and the newest, taken in the same mode, walks only
  // the paths the watch saw change and those the base couldn't read or record, such as a large file not yet settled, as a
  // walk of the whole folder would try them again, and takes the rest from that base, as a compare does; null to walk the
  // whole folder, as after a restore's recovery wrote a newer checkpoint, when the base has no kept paths of its own, so
  // the walk keeps them again for a preview, or, once it has walked them, when a folder that came or went changes the
  // ignore files or repositories under those paths.
  private async findWatchedAsync(
    store: FolderStore, mode: CaptureMode, index: FolderIndex, newest: NewestCheckpoint | null, watch: FolderWatch | null, signal: AbortSignal
  ): Promise<WatchedPaths | null> {
    const changes = watch?.changes() ?? null;
    if (Object.isNull(changes) || changes.checkpoint !== index.checkpoint || newest?.isOf(index.checkpoint) !== true)
      return null;
    if ((await KeptPaths.readAsync(store.keptFile))?.checkpoint !== index.checkpoint)
      return null;
    const base = await this.loader.readRecordAsync(store, changes.checkpoint, signal);
    if (base?.checkpoint.mode !== mode)
      return null;
    return new WatchedPaths([...new Set([...changes.paths, ...base.checkpoint.unreadPaths.map(t => t.path)])], base);
  }

  private async walkWatchedAsync(store: FolderStore, folder: string, mode: CaptureMode, since: WatchedPaths, signal: AbortSignal): Promise<WatchedWalk | null> {
    const { base, paths } = since;
    const walk = await this.walker.walkAsync(folder, mode, signal, paths);
    if (Object.isNull(walk))
      return null;
    const listing = await this.loader.listCheckpointAsync(store, base, signal, paths);
    return IgnoreRules.holdSameUnder(listing.rules, walk.rules, paths) ? new WatchedWalk(paths, walk, base) : null;
  }

  // A capture keeps what its walk of the whole folder left as it was, for a preview with the folder's watch. One that
  // walked only some paths, as the watch's or the given ones, keeps that of the index's checkpoint elsewhere, as its watch
  // names whatever changed there since; with none for that checkpoint, or when that one was taken in another mode, it keeps
  // none, so the preview walks the whole folder.
  private static async keepAsync(store: FolderStore, walk: WalkResult, paths: readonly string[] | null, previous: string | null, checkpoint: string): Promise<void> {
    if (Object.isNull(paths)) {
      await StoreFile.writeAsync(store.keptFile, KeptPaths.of(walk, checkpoint).toJson());

      return;
    }
    const before = await KeptPaths.readAsync(store.keptFile);
    if (!Object.isNull(before) && before.checkpoint === previous)
      await StoreFile.writeAsync(store.keptFile, before.since(walk, paths, checkpoint).toJson());
  }

  private static goneSince(index: FolderIndex, walk: WalkResult, cutoff: bigint | null): readonly string[] {
    if (Object.isNull(cutoff))
      return [];
    const walked = new Set(walk.entries.map(t => t.path));
    const leftOut = new Set([...walk.ignoredPaths, ...walk.repositoryPaths, ...walk.unreadPaths.map(t => t.path)]);
    return index.entries.map(t => t.path).filter(path => {
      if (walked.has(path) || leftOut.has(path))
        return false;
      if (walk.folderTimes.has(path) && walk.entries.some(t => t.path.startsWith(`${path}${Resources.relativePathSeparator}`) && !CheckpointCapture.isAtOrAfter(t, cutoff)))
        return false;
      let folder = path;
      let time = walk.folderTimes.get(folder);
      while (Object.isUndefined(time)) {
        if (leftOut.has(folder))
          return false;
        folder = RelativePath.parentOf(folder);
        time = walk.folderTimes.get(folder);
      }
      return time >= cutoff;
    });
  }

  private static isAtOrAfter(entry: WalkedEntry | IndexEntry, cutoff: bigint | null): boolean {
    return !Object.isNull(cutoff) && (entry.modified >= cutoff || entry.changed >= cutoff);
  }

  private static tooLarge(size: number): CaptureResult {
    return new CaptureResult(CaptureOutcome.TooLarge, null, null, null, size, Resources.maximumCaptureContent);
  }

  private static needsRead(entry: WalkedEntry, index: FolderIndex, cutoff: bigint | null): boolean {
    return !entry.isTooLarge && Object.isNull(index.findUnchanged(entry)) && !CheckpointCapture.isAtOrAfter(entry, cutoff);
  }

  private async importAsync(store: FolderStore, write: (input: InputWriter) => Promise<Checkpoint | null>, signal: AbortSignal): Promise<Checkpoint | null> {
    const { written: taken, commit } = await this.git.importAsync(store, write, signal).catch((error: unknown) => {
      this.lister.forget(store);
      throw error;
    });
    if (Object.isNull(taken) || Object.isNull(commit)) {
      this.lister.forget(store);
      return null;
    }
    this.lister.remember(store, taken.id, commit);
    return taken;
  }

  private static rulePathsOf(paths: readonly string[] | null, earlier: IgnoreRecord | null): readonly string[] | null {
    if (Object.isNull(paths))
      return null;
    if (Object.isNull(earlier))
      return paths;
    return Object.isNull(earlier.paths) ? null : [...new Set([...earlier.paths, ...paths])];
  }

  private static formatCommit(
    checkpoint: Checkpoint, parent: string | null, kept: readonly IndexEntry[], rules: readonly (readonly [string, string])[] = [], base: readonly IndexEntry[] | null = null
  ): string {
    const signature = Resources.formatCommitSignature(Math.floor(checkpoint.time.getTime() / Resources.millisecondsPerSecond));
    const message = Resources.formatCheckpointMessage(checkpoint.id);
    return [
      Resources.formatFastImportCommit(`${Resources.checkpointReferencePrefix}${checkpoint.id}`),
      Resources.formatFastImportMark(Resources.commitMark),
      Resources.formatFastImportAuthor(signature),
      Resources.formatFastImportCommitter(signature),
      Resources.formatFastImportData(Buffer.byteLength(message)),
      message,
      ...(Object.isNull(parent) ? [] : [Resources.formatFastImportFrom(parent)]),
      ...Object.isNull(base) ? [Resources.fastImportDeleteAll, ...kept.map(t => CheckpointCapture.formatModify(t))] : CheckpointCapture.formatChanges(base, kept),
      ...rules.map(([folder, objectId]) => Resources.formatFastImportModify(EntryKind.File.gitMode, objectId, GitPath.quote(GitPath.ofRule(folder)))),
      ""
    ].join(Resources.lineFeed);
  }

  private static formatChanges(base: readonly IndexEntry[], kept: readonly IndexEntry[]): readonly string[] {
    const before = new Map(base.map(t => [t.path, t]));
    const paths = new Set(kept.map(t => t.path));
    return [
      Resources.formatFastImportDelete(GitPath.quote(Resources.rulesFolder)),
      ...base.filter(t => !paths.has(t.path)).map(t => Resources.formatFastImportDelete(GitPath.quote(GitPath.ofEntry(t.path)))),
      ...kept.filter(t => !CheckpointCapture.isStored(before.get(t.path), t)).map(t => CheckpointCapture.formatModify(t))
    ];
  }

  private static commitOf(newest: NewestCheckpoint | null): string | null {
    return newest?.commit ?? null;
  }

  private static isStored(earlier: IndexEntry | undefined, entry: IndexEntry): boolean {
    return !Object.isUndefined(earlier) && earlier.kind === entry.kind && earlier.objectId === entry.objectId;
  }

  private static formatModify(entry: IndexEntry): string {
    return Resources.formatFastImportModify(entry.kind.gitMode, entry.objectId, GitPath.quote(GitPath.ofEntry(entry.path)));
  }

  private static formatInline(treePath: string, content: Buffer): Buffer {
    const command = Resources.formatFastImportInline(EntryKind.File.gitMode, GitPath.quote(treePath), content.length);
    return Buffer.concat([Buffer.from(command), content, Buffer.from(Resources.lineFeed)]);
  }
}
