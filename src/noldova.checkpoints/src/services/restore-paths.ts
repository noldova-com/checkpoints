/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { BigIntStats } from "node:fs";
import type { FileHandle, link } from "node:fs/promises";
import path from "node:path";
import timers from "node:timers/promises";

import "@noldova/context.core";

import { RestoreStepFailedException } from "../exceptions/restore-step-failed.exception.ts";
import { RestoreStepException } from "../exceptions/restore-step.exception.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { FolderFileReader } from "./folder-file.reader.ts";
import { WholeWrite } from "./whole-write.ts";

export class RestorePaths {
  public static locationOf(folder: string, relativePath: string): string {
    return relativePath === "" ? folder : path.join(folder, ...relativePath.split(Resources.relativePathSeparator));
  }

  public static async lstatAsync(location: string): Promise<BigIntStats | null> {
    return await Failures.recoverAsync(DiskFiles.promises.lstat(location, { bigint: true }), t => Failures.isAbsent(t), null);
  }

  public static fileIdOf(stats: BigIntStats): string {
    return Resources.formatFileId(stats.dev, stats.ino);
  }

  public static isFolder(stats: BigIntStats | null): boolean {
    return !Object.isNull(stats) && stats.isDirectory() && !stats.isSymbolicLink();
  }

  public static async isEmptyFolderAsync(location: string): Promise<boolean> {
    return RestorePaths.isFolder(await RestorePaths.lstatAsync(location)) && (await DiskFiles.promises.readdir(location)).length === 0;
  }

  public static async folderIdAsync(location: string): Promise<string | null> {
    const stats = await RestorePaths.lstatAsync(location);
    return !Object.isNull(stats) && RestorePaths.isFolder(stats) ? RestorePaths.fileIdOf(stats) : null;
  }

  public static async hasExactNameAsync(location: string): Promise<boolean> {
    return (await DiskFiles.promises.readdir(path.dirname(location))).includes(path.basename(location));
  }

  public static async placeAsync(
    relativePath: string,
    from: string,
    moving: BigIntStats,
    to: string,
    taken: new (relativePath: string) => RestoreStepException,
    created: (copy: BigIntStats) => Promise<void>,
    createLink: typeof link,
    recorded: readonly (string | null)[],
    check: () => Promise<void>): Promise<void> {
    if (moving.isDirectory()) {
      await RestorePaths.retryAsync(relativePath, async () => {
        await check();
        if (!Object.isNull(await RestorePaths.lstatAsync(to)))
          throw new taken(relativePath);
        await DiskFiles.promises.rename(from, to);
      });
      return;
    }
    const own = [...recorded];
    const made = await RestorePaths.retryAsync(relativePath, async () => {
      await check();
      const earlier = await RestorePaths.lstatAsync(to);
      if (!Object.isNull(earlier) && own.includes(RestorePaths.fileIdOf(earlier)) && await RestorePaths.isWholeCopyAsync(to, earlier, from, moving))
        await DiskFiles.promises.unlink(to);
      return await RestorePaths.makeAsync(from, moving, to, createLink, async copy => {
        own.push(RestorePaths.fileIdOf(copy));
        await created(copy);
      });
    });
    const there = await RestorePaths.lstatAsync(to);
    if (Object.isNull(there) || (!made && !await RestorePaths.isSameAsync(from, moving, to, there)))
      throw new taken(relativePath);
    await RestorePaths.retryAsync(relativePath, async () => {
      await check();
      const left = await RestorePaths.lstatAsync(from);
      const placed = await RestorePaths.lstatAsync(to);
      const isPlaced = !Object.isNull(placed) && RestorePaths.fileIdOf(placed) === RestorePaths.fileIdOf(there);
      const isShared = !Object.isNull(left) && RestorePaths.fileIdOf(left) === RestorePaths.fileIdOf(there);
      if (!isPlaced || (!isShared && !RestorePaths.isUnchanged(moving, left)))
        throw new taken(relativePath);
      await DiskFiles.promises.unlink(from);
    });
  }

  // Whether the item a look found at a location is exactly the file or link of an object id, and still is that item after it was read. A read
  // that is tried again compares with the same look, so another item that took its place between two tries doesn't pass, whatever it holds.
  // Windows gives a link's target with its own separator.
  public static async holdsAsync(location: string, found: BigIntStats, objectId: string | null, isLink: boolean): Promise<boolean> {
    if (!(isLink ? found.isSymbolicLink() : found.isFile()) || !RestorePaths.isUnchanged(found, await RestorePaths.lstatAsync(location)))
      return false;
    const ids = isLink ? await RestorePaths.linkIdsOfAsync(location) : [await FolderFileReader.objectIdOfAsync(location, false)];
    return ids.some(t => t === objectId) && RestorePaths.isUnchanged(found, await RestorePaths.lstatAsync(location));
  }

  public static async retryAsync<T>(relativePath: string, change: () => Promise<T>): Promise<T> {
    return await RestorePaths.attemptAsync(relativePath, change, 1);
  }

  private static async makeAsync(
    from: string,
    moving: BigIntStats,
    to: string,
    createLink: typeof link,
    created: (copy: BigIntStats) => Promise<void>): Promise<boolean> {
    try {
      await (moving.isSymbolicLink() ? RestorePaths.relinkAsync(from, to, created) : RestorePaths.linkOrCopyAsync(from, moving, to, createLink, created));
      return true;
    }
    catch (error) {
      if (Failures.codeOf(error) === Resources.existsCode)
        return false;
      throw error;
    }
  }

  private static async relinkAsync(from: string, to: string, created: (copy: BigIntStats) => Promise<void>): Promise<void> {
    const target = await DiskFiles.promises.readlink(from, Resources.bufferEncoding);
    const pointed = await Failures.recoverAsync(DiskFiles.promises.stat(path.resolve(path.dirname(to), target.toString(Resources.utf8Encoding))), t => RestorePaths.isUnresolved(t), null);
    return await DiskFiles.promises.symlink(target, to, pointed?.isDirectory() === true ? Resources.folderLinkType : Resources.fileLinkType)
      .then(async () => await DiskFiles.promises.lstat(to, { bigint: true }))
      .then(created);
  }

  private static async linkOrCopyAsync(
    from: string,
    moving: BigIntStats,
    to: string,
    createLink: typeof link,
    created: (copy: BigIntStats) => Promise<void>): Promise<void> {
    try {
      await createLink(from, to);
      return;
    }
    catch (error) {
      if (!Failures.hasCode(error, Resources.noHardLinkCodes))
        throw error;
    }
    const copy = await DiskFiles.promises.open(to, Resources.exclusiveWriteFlag);
    let written = 0;
    try {
      await created(await copy.stat({ bigint: true }));
      for await (const chunk of DiskFiles.createReadStream(from))
        await WholeWrite.writeAsync(copy, Buffer.from(chunk), t => {
          written += t;
        });
      await copy.utimes(moving.atime, moving.mtime);
      await copy.chmod(Number(moving.mode & Resources.modeBits));
      await copy.sync();
    }
    catch (error) {
      await Failures.recoverAsync(RestorePaths.retryAsync(to, () => RestorePaths.removeUnfinishedAsync(copy, BigInt(written), from, to)), () => true, undefined);
      throw error;
    }
    finally {
      await copy.close();
    }
  }

  // Takes away a copy that failed before it was finished, while the restore still has it open and knows how many bytes it wrote: only one that
  // holds exactly those goes, so one someone emptied or shortened meanwhile stays, whichever try this is. Once it is closed, as after a stop,
  // nothing tells a copy that was cut off from such a file, so only one that is whole counts as the restore's. One it wrote nothing to goes also
  // when its original is gone, which a read of the original can't tell.
  private static async removeUnfinishedAsync(copy: FileHandle, written: bigint, from: string, to: string): Promise<void> {
    const own = await copy.stat({ bigint: true });
    const there = await RestorePaths.lstatAsync(to);
    if (!Object.isNull(there) && RestorePaths.fileIdOf(there) === RestorePaths.fileIdOf(own) && there.size === written &&
      (written === 0n || await RestorePaths.isStartOfAsync(to, there, from)))
      await DiskFiles.promises.unlink(to);
  }

  // Whether the file a look found at a location is a copy of another that holds all of it, as one whose original a stop left beside it.
  private static async isWholeCopyAsync(location: string, before: BigIntStats, from: string, moving: BigIntStats): Promise<boolean> {
    return moving.isFile() && RestorePaths.fileIdOf(before) !== RestorePaths.fileIdOf(moving) && before.size === moving.size &&
      await RestorePaths.isStartOfAsync(location, before, from);
  }

  // Whether the file a look found at a location holds nothing but the start of another file, or all of it, and still is as the look found it.
  private static async isStartOfAsync(location: string, before: BigIntStats, whole: string): Promise<boolean> {
    return before.isFile() && await FolderFileReader.isStartOfAsync(location, whole) && RestorePaths.isUnchanged(before, await RestorePaths.lstatAsync(location));
  }

  private static isUnresolved(error: unknown): boolean {
    return Failures.isAbsent(error) || Failures.hasCode(error, Resources.deniedCodes) || Failures.hasCode(error, Resources.changingCodes);
  }

  private static async isSameAsync(from: string, moving: BigIntStats, to: string, there: BigIntStats): Promise<boolean> {
    if (RestorePaths.fileIdOf(there) === RestorePaths.fileIdOf(moving))
      return true;
    return moving.isSymbolicLink() && there.isSymbolicLink() && (await DiskFiles.promises.readlink(to, Resources.bufferEncoding)).equals(await DiskFiles.promises.readlink(from, Resources.bufferEncoding));
  }

  public static isUnchanged(before: BigIntStats, after: BigIntStats | null): boolean {
    return !Object.isNull(after) && RestorePaths.fileIdOf(after) === RestorePaths.fileIdOf(before) && after.size === before.size &&
      after.mtimeNs === before.mtimeNs && after.ctimeNs === before.ctimeNs;
  }

  private static async linkIdsOfAsync(location: string): Promise<readonly string[]> {
    const target = await DiskFiles.promises.readlink(location, Resources.bufferEncoding);
    const written = Buffer.from(target.toString(Resources.latin1Encoding).replaceAll(path.sep, Resources.relativePathSeparator), Resources.latin1Encoding);
    return [target, written].map(t => FolderFileReader.linkIdOf(t));
  }

  private static async attemptAsync<T>(relativePath: string, change: () => Promise<T>, attempt: number): Promise<T> {
    try {
      return await change();
    }
    catch (error) {
      if (error instanceof RestoreStepException || !(error instanceof Error))
        throw error;
      if (!Failures.hasCode(error, Resources.retriedCodes) || attempt === Resources.maximumReadAttempts)
        throw new RestoreStepFailedException(relativePath, error);
    }
    await timers.setTimeout(Resources.retryDelayMilliseconds * attempt);
    return await RestorePaths.attemptAsync(relativePath, change, attempt + 1);
  }
}
