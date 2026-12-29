/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import { lstat, readdir, stat } from "node:fs/promises";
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
import { Failures } from "./failures.ts";
import { FolderLimit } from "./folder-limit.ts";
import { IgnoreFileReader } from "./ignore-file.reader.ts";
import { NameDecoder } from "./name-decoder.ts";
import { RelativePath } from "./relative-path.ts";
import { RepositoryName } from "./repository-name.ts";
import { RestoreScope } from "./restore-scope.ts";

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

  // The size of the files at or under the paths that `counts` takes, as far as it was counted: it ends once the size is over the limit. It
  // reads many entries at a time, those of the folders nearest the top first, so clones with very many small files don't hold
  // back what is beside them.
  public async countAsync(
    folder: string, mode: CaptureMode, signal: AbortSignal, paths: readonly string[] | null, counts: (entry: WalkedEntry) => boolean, limit: number): Promise<number> {
    const scope = Object.isNull(paths) ? null : new RestoreScope(paths);
    return await this.limit.runAsync(folder, signal, deadline =>
      Failures.recoverAsync(this.countFolderAsync(folder, mode, scope, counts, limit, deadline), t => Failures.isAbsent(t), 0));
  }

  private async countFolderAsync(
    folder: string, mode: CaptureMode, scope: RestoreScope | null, counts: (entry: WalkedEntry) => boolean, limit: number, deadline: CommandDeadline): Promise<number> {
    const names = await readdir(folder, Resources.bufferEncoding);
    const result = new WalkResult(mode === CaptureMode.IgnoreFiles ? new IgnoreRules(await CaseProbe.ignoresCaseAsync(folder, names, this.platform)) : null);
    const databases = await this.databases?.fileIdsAsync() ?? null;
    let size = 0;
    let level = await FolderWalker.listUncountedAsync(folder, "", names, scope, result);
    while (level.length > 0) {
      const current = level;
      const next: UncountedPath[] = [];
      let taken = 0;
      const readAsync = async (): Promise<void> => {
        for (let at = current[taken++]; !Object.isUndefined(at) && size <= limit; at = current[taken++]) {
          deadline.signal.throwIfAborted();
          deadline.restart();
          const { location, path: childPath, repositories, scope: childScope } = at;
          const read = await FolderWalker.readChildAsync(location, t => FolderWalker.leavesOut(t, childPath, repositories, result)).catch((t: unknown) => ReadFailure.of(t));
          if (read instanceof ReadFailure || Object.isNull(read))
            continue;
          if (!Object.isNull(read.names)) {
            for (const child of await FolderWalker.listUncountedAsync(location, childPath, read.names, childScope, result))
              next.push(child);
            continue;
          }
          const kind = EntryKind.ofStats(this.platform, read.stats);
          const entry = Object.isNull(kind) || !Object.isNull(childScope) ? null : new WalkedEntry(childPath, location, kind, read.stats);
          if (!Object.isNull(entry) && databases?.has(entry.fileId) !== true && counts(entry))
            size += entry.size;
        }
      };
      await Promise.all(Array.from({ length: Resources.countedAtOnce }, readAsync));
      level = size > limit ? [] : next;
    }
    return size;
  }

  private async walkFolderAsync(folder: string, mode: CaptureMode, scope: RestoreScope | null, deadline: CommandDeadline): Promise<WalkResult> {
    const names = (await readdir(folder, Resources.bufferEncoding)).sort(Buffer.compare);
    const result = new WalkResult(mode === CaptureMode.IgnoreFiles ? new IgnoreRules(await CaseProbe.ignoresCaseAsync(folder, names, this.platform)) : null);
    const root = await stat(folder, { bigint: true });
    result.addFolder("", FolderWalker.idOf(root), FolderWalker.timeOf(root));
    await this.walkNamesAsync(folder, "", names, scope, result, deadline);
    result.addFolder("", FolderWalker.idOf(root), FolderWalker.timeOf(await stat(folder, { bigint: true })));
    if (!Object.isNull(this.databases))
      result.leaveOut(await this.databases.fileIdsAsync(), ReadFailure.Denied);
    return result;
  }

  private static idOf(stats: BigIntStats): string {
    return Resources.formatFileId(stats.dev, stats.ino);
  }

  private static async readChildAsync(location: string, leavesOut: (stats: BigIntStats) => boolean): Promise<WalkedChild | null> {
    const stats = await lstat(location, { bigint: true });
    if (leavesOut(stats))
      return null;
    return new WalkedChild(stats, stats.isDirectory() ? (await readdir(location, Resources.bufferEncoding)).sort(Buffer.compare) : null);
  }

  private static async listUncountedAsync(
    location: string, folderPath: string, names: readonly Buffer[], scope: RestoreScope | null, result: WalkResult): Promise<readonly UncountedPath[]> {
    const decoded = NameDecoder.decode(names, folderPath, result);
    const repositoryNames = decoded.filter(t => RepositoryName.matches(t));
    const repositories = await FolderWalker.readRepositoryIdsAsync(location, repositoryNames);
    if (!Object.isNull(result.rules))
      await FolderWalker.readRulesAsync(result.rules, location, folderPath, repositoryNames);
    const listed: UncountedPath[] = [];
    for (const name of decoded.filter(t => !RepositoryName.matches(t))) {
      const childPath = RelativePath.join(folderPath, name);
      if (Object.isNull(scope) || scope.reports(childPath))
        listed.push(new UncountedPath(path.join(location, name), childPath, repositories, scope?.includes(childPath) === false ? scope : null));
    }
    return listed;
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
    const target = await stat(location).catch((t: unknown) => ReadFailure.of(t));
    if (target === ReadFailure.Gone || target === ReadFailure.Changing)
      return LinkKind.File;
    if (target instanceof ReadFailure)
      return target;
    return target.isDirectory() ? LinkKind.Folder : LinkKind.File;
  }

  private static async readRepositoryIdsAsync(location: string, names: readonly string[]): Promise<ReadonlySet<string>> {
    const read = await Promise.all(names.map(t => lstat(path.join(location, t), { bigint: true }).catch(ReadFailure.of)));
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
      const after = await lstat(location, { bigint: true }).catch((t: unknown) => ReadFailure.of(t));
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
