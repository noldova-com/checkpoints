/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats, Dirent } from "node:fs";
import path from "node:path";

import "@noldova/context.core";
import { CaptureMode } from "@noldova/checkpoints.protocol";

import { EntryKind } from "../models/entry-kind.ts";
import { IgnoreFile } from "../models/ignore-file.ts";
import { IgnoreRules } from "../models/ignore-rules.ts";
import { LinkKind } from "../models/link-kind.ts";
import { LinkRecord } from "../models/link-record.ts";
import { ReadFailure } from "../models/read-failure.ts";
import { UncountedPath } from "../models/uncounted-path.ts";
import { WalkedChild } from "../models/walked-child.ts";
import { WalkedEntry } from "../models/walked-entry.ts";
import { WalkResult } from "../models/walk-result.ts";
import { Resources } from "../resources.ts";
import type { AppDatabases } from "./app-databases.ts";
import { CaseProbe } from "./case-probe.ts";
import type { CommandDeadline } from "./command-deadline.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { FolderLimit } from "./folder-limit.ts";
import { IgnoreFileReader } from "./ignore-file.reader.ts";
import { NameDecoder } from "./name-decoder.ts";
import { RelativePath } from "./relative-path.ts";
import { RepositoryName } from "./repository-name.ts";
import { RestoreScope } from "./restore-scope.ts";
import { SpreadQueue } from "./spread-queue.ts";

// Walks a folder's tree within its limit, which each entry the walk reaches starts again.
export class FolderWalker {
  private readonly databases: AppDatabases | null;
  private readonly limit: FolderLimit;
  private readonly platform: string;

  public constructor(platform: string, limit: FolderLimit = new FolderLimit(), databases: AppDatabases | null = null) {
    this.databases = databases;
    this.limit = limit;
    this.platform = platform;
  }

  public async walkAsync(folder: string, mode: CaptureMode, signal: AbortSignal, paths: readonly string[] | null = null): Promise<WalkResult | null> {
    const scope = Object.isNull(paths) ? null : new RestoreScope(paths);
    return await this.limit.runAsync(folder, signal, deadline => Failures.recoverAsync(this.walkFolderAsync(folder, mode, scope, deadline), t => Failures.isAbsent(t), null));
  }

  // The size of the files at or under the paths that `counts` takes, as far as it was counted: it ends once the size is over
  // the limit. Listing names is quick and reading sizes is slow, so after each level of folders it reads the sizes of some of
  // the files listed so far, spread over all of them: large files are met early wherever they lie, whatever lies beside them.
  public async countAsync(
    folder: string, mode: CaptureMode, signal: AbortSignal, paths: readonly string[] | null, counts: (entry: WalkedEntry) => boolean, limit: number): Promise<number> {
    const scope = Object.isNull(paths) ? null : new RestoreScope(paths);
    return await this.limit.runAsync(folder, signal, deadline =>
      Failures.recoverAsync(this.countFolderAsync(folder, mode, scope, counts, limit, deadline), t => Failures.isAbsent(t), 0));
  }

  private async countFolderAsync(
    folder: string, mode: CaptureMode, scope: RestoreScope | null, counts: (entry: WalkedEntry) => boolean, limit: number, deadline: CommandDeadline): Promise<number> {
    const names = await DiskFiles.promises.readdir(folder, Resources.bufferEncoding);
    const result = new WalkResult(mode === CaptureMode.IgnoreFiles ? new IgnoreRules(await CaseProbe.ignoresCaseAsync(folder, names, this.platform)) : null);
    const databases = await this.databases?.fileIdsAsync() ?? null;
    const files: UncountedPath[] = [];
    let folders = await FolderWalker.listUncountedAsync(folder, "", scope, result, files);
    let size = 0;
    const addAsync = async (file: UncountedPath): Promise<void> => {
      const added = await this.countFileAsync(file, databases, counts, result);
      size += added;
    };
    const isOver = (): boolean => size > limit;
    while (folders.length > 0) {
      const inner: UncountedPath[] = [];
      await FolderWalker.eachAsync(new SpreadQueue(folders), folders.length, deadline, isOver, async at => {
        const stats = await DiskFiles.promises.lstat(at.location, { bigint: true });
        if (!stats.isDirectory() && Object.isNull(at.scope))
          files.push(at);
        if (stats.isDirectory() && !FolderWalker.leavesOut(stats, at.path, at.repositories, result))
          for (const child of await FolderWalker.listUncountedAsync(at.location, at.path, at.scope, result, files))
            inner.push(child);
      });
      folders = inner;
      await FolderWalker.eachAsync(new SpreadQueue(files), Resources.countedPerLevel, deadline, isOver, addAsync);
    }
    await FolderWalker.eachAsync(new SpreadQueue(files), files.length, deadline, isOver, addAsync);
    return size;
  }

  private async countFileAsync(
    file: UncountedPath, databases: ReadonlySet<string> | null, counts: (entry: WalkedEntry) => boolean, result: WalkResult): Promise<number> {
    const stats = await DiskFiles.promises.lstat(file.location, { bigint: true });
    const kind = EntryKind.ofStats(this.platform, stats);
    if (Object.isNull(kind) || FolderWalker.leavesOut(stats, file.path, file.repositories, result))
      return 0;
    const entry = new WalkedEntry(file.path, file.location, kind, stats);
    return databases?.has(entry.fileId) !== true && counts(entry) ? entry.size : 0;
  }

  private async walkFolderAsync(folder: string, mode: CaptureMode, scope: RestoreScope | null, deadline: CommandDeadline): Promise<WalkResult> {
    const names = (await DiskFiles.promises.readdir(folder, Resources.bufferEncoding)).sort(Buffer.compare);
    const result = new WalkResult(mode === CaptureMode.IgnoreFiles ? new IgnoreRules(await CaseProbe.ignoresCaseAsync(folder, names, this.platform)) : null);
    const root = await DiskFiles.promises.stat(folder, { bigint: true });
    result.addFolder("", FolderWalker.idOf(root), FolderWalker.timeOf(root));
    await this.walkNamesAsync(folder, "", names, scope, result, deadline);
    result.addFolder("", FolderWalker.idOf(root), FolderWalker.timeOf(await DiskFiles.promises.stat(folder, { bigint: true })));
    if (!Object.isNull(this.databases))
      result.leaveOut(await this.databases.fileIdsAsync(), ReadFailure.Denied);
    return result;
  }

  private static idOf(stats: BigIntStats): string {
    return Resources.formatFileId(stats.dev, stats.ino);
  }

  private static async readChildAsync(location: string, leavesOut: (stats: BigIntStats) => boolean): Promise<WalkedChild | null> {
    const stats = await DiskFiles.promises.lstat(location, { bigint: true });
    if (leavesOut(stats))
      return null;
    return new WalkedChild(stats, stats.isDirectory() ? (await DiskFiles.promises.readdir(location, Resources.bufferEncoding)).sort(Buffer.compare) : null);
  }

  // Takes up to `count` paths from the queue, many at a time, until `isDone`; a path that can't be read is passed over, as the
  // walk is what says so.
  private static async eachAsync(
    queue: SpreadQueue<UncountedPath>, count: number, deadline: CommandDeadline, isDone: () => boolean, read: (path: UncountedPath) => Promise<void>): Promise<void> {
    let left = count;
    const readNextAsync = async (): Promise<void> => {
      while (left-- > 0 && !isDone()) {
        const path = queue.take();
        if (Object.isUndefined(path))
          return;
        deadline.signal.throwIfAborted();
        deadline.restart();
        await read(path).catch((t: unknown) => ReadFailure.of(t));
      }
    };
    await Promise.all(Array.from({ length: Resources.countedAtOnce }, readNextAsync));
  }

  // Adds the plain files a folder holds to `files`, and answers the rest, as only `lstat` tells which are folders: a listing on
  // Windows gives a folder that is a mounted volume or a cloud drive's as a link.
  private static async listUncountedAsync(
    location: string, folderPath: string, scope: RestoreScope | null, result: WalkResult, files: UncountedPath[]): Promise<UncountedPath[]> {
    const found = await DiskFiles.promises.readdir(location, { encoding: Resources.bufferEncoding, withFileTypes: true });
    const decode = (entries: readonly Dirent<Buffer>[]): readonly string[] => NameDecoder.decode(entries.map(t => t.name), folderPath, result);
    const otherNames = decode(found.filter(t => !t.isFile()));
    const fileNames = decode(found.filter(t => t.isFile()));
    const repositoryNames = [...otherNames, ...fileNames].filter(t => RepositoryName.matches(t));
    const repositories = await FolderWalker.readRepositoryIdsAsync(location, repositoryNames);
    if (!Object.isNull(result.rules))
      await FolderWalker.readRulesAsync(result.rules, location, folderPath, repositoryNames);
    const uncounted = (names: readonly string[]): UncountedPath[] => names.filter(t => !RepositoryName.matches(t)).map(t => {
      const childPath = RelativePath.join(folderPath, t);
      return new UncountedPath(path.join(location, t), childPath, repositories, scope?.includes(childPath) === false ? scope : null);
    });
    for (const file of uncounted(fileNames).filter(t => Object.isNull(t.scope)))
      files.push(file);
    return uncounted(otherNames).filter(t => t.scope?.reports(t.path) !== false);
  }

  private static timeOf(stats: BigIntStats): bigint {
    return stats.mtimeNs > stats.ctimeNs ? stats.mtimeNs : stats.ctimeNs;
  }

  private static leavesOut(stats: BigIntStats, childPath: string, repositories: ReadonlySet<string>, result: WalkResult): boolean {
    if (repositories.has(FolderWalker.idOf(stats))) {
      result.addRepositoryPath(childPath);
      return true;
    }
    if (result.rules?.isIgnored(childPath, stats.isDirectory()) !== true)
      return false;
    result.addIgnoredPath(childPath);
    return true;
  }

  private static async readLinkKindAsync(location: string): Promise<LinkKind | ReadFailure> {
    const target = await DiskFiles.promises.stat(location).catch((t: unknown) => ReadFailure.of(t));
    if (target === ReadFailure.Gone || target === ReadFailure.Changing)
      return LinkKind.File;
    if (target instanceof ReadFailure)
      return target;
    return target.isDirectory() ? LinkKind.Folder : LinkKind.File;
  }

  private static async readRepositoryIdsAsync(location: string, names: readonly string[]): Promise<ReadonlySet<string>> {
    const read = await Promise.all(names.map(t => DiskFiles.promises.lstat(path.join(location, t), { bigint: true }).catch(ReadFailure.of)));
    return new Set(read.filter((t): t is BigIntStats => !(t instanceof ReadFailure)).map(t => FolderWalker.idOf(t)));
  }

  private static async readRulesAsync(rules: IgnoreRules, location: string, folderPath: string, repositoryNames: readonly string[]): Promise<void> {
    if (folderPath !== "" && repositoryNames.length > 0)
      rules.addRepositoryFolder(folderPath);

    const content = await IgnoreFileReader.readAsync(path.join(location, Resources.ignoreFileName));
    if (!Object.isNull(content))
      rules.addFile(new IgnoreFile(folderPath, content, rules.ignoresCase));
  }

  private async walkChildAsync(
    location: string, childPath: string, repositories: ReadonlySet<string>, scope: RestoreScope | null, result: WalkResult, deadline: CommandDeadline): Promise<boolean> {
    const read = await FolderWalker.readChildAsync(location, t => FolderWalker.leavesOut(t, childPath, repositories, result))
      .catch((t: unknown) => ReadFailure.of(t));
    if (read instanceof ReadFailure)
      return result.addFailure(childPath, read);
    if (Object.isNull(read))
      return false;

    const { stats, names } = read;
    if (!Object.isNull(names)) {
      result.addFolder(childPath, FolderWalker.idOf(stats), FolderWalker.timeOf(stats));
      if (!await this.walkNamesAsync(location, childPath, names, scope, result, deadline))
        result.addEmptyFolder(childPath);
      const after = await DiskFiles.promises.lstat(location, { bigint: true }).catch((t: unknown) => ReadFailure.of(t));
      if (after instanceof ReadFailure)
        result.forgetFolderTime(childPath);
      else
        result.addFolder(childPath, FolderWalker.idOf(stats), FolderWalker.timeOf(after));
      return true;
    }

    const kind = EntryKind.ofStats(this.platform, stats);
    if (Object.isNull(kind))
      return false;
    if (kind !== EntryKind.Link || this.platform !== Resources.windowsPlatform) {
      result.addEntry(new WalkedEntry(childPath, location, kind, stats));
      return true;
    }

    const linkKind = await FolderWalker.readLinkKindAsync(location);
    if (linkKind instanceof ReadFailure)
      return result.addFailure(childPath, linkKind);
    result.addEntry(new WalkedEntry(childPath, location, kind, stats));
    result.addLink(new LinkRecord(childPath, linkKind));
    return true;
  }

  private async walkNamesAsync(
    location: string, folderPath: string, names: readonly Buffer[], scope: RestoreScope | null, result: WalkResult, deadline: CommandDeadline): Promise<boolean> {
    const decoded = NameDecoder.decode(names, folderPath, result);
    const repositoryNames = decoded.filter(t => RepositoryName.matches(t));
    for (const name of repositoryNames)
      result.addRepositoryPath(RelativePath.join(folderPath, name));
    if (repositoryNames.length > 0)
      result.addRepositoryFolder(folderPath);
    const repositories = await FolderWalker.readRepositoryIdsAsync(location, repositoryNames);
    if (!Object.isNull(result.rules))
      await FolderWalker.readRulesAsync(result.rules, location, folderPath, repositoryNames);
    let kept = decoded.length < names.length;
    for (const name of decoded.filter(t => !RepositoryName.matches(t))) {
      deadline.signal.throwIfAborted();
      deadline.restart();
      const childPath = RelativePath.join(folderPath, name);
      if (!Object.isNull(scope) && !scope.reports(childPath)) {
        result.addPartialFolder(folderPath);
        kept = true;
      }
      else if (await this.walkChildAsync(path.join(location, name), childPath, repositories, scope?.includes(childPath) === false ? scope : null, result, deadline))
        kept = true;
    }
    return kept;
  }
}
