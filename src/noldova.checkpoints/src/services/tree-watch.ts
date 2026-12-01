/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { watch, type FSWatcher } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import type { WatchHandle } from "../models/watch-opener.ts";
import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { RepositoryName } from "./repository-name.ts";

// A watch of each folder in a tree, for a system without a watch of a whole tree, as Linux's inotify: it adds the folders
// a change brings and drops those that go, and ends when one of them can't be watched or reports an error while it's
// still there, since a change in it could then be missed. Ported from noldova-com/git's FolderTreeWatch, without its
// ignored folders and its rewalk, which a change to an ignore file needs there and ends the watch here.
export class TreeWatch implements WatchHandle {
  private static burst: number = 0;
  private static readonly open: Set<TreeWatch> = new Set();
  private adds: Promise<void> = Promise.resolve();
  private readonly burstLimit: number;
  private readonly folder: string;
  private readonly lose: () => void;
  private readonly note: (path: string | null) => void;
  private readonly stop: AbortController = new AbortController();
  private readonly watchers: Map<string, FSWatcher> = new Map();

  private constructor(folder: string, note: (path: string | null) => void, lose: () => void, queueLimit: number) {
    this.burstLimit = Math.floor(queueLimit / 2);
    this.folder = folder;
    this.lose = lose;
    this.note = note;
  }

  // Watches every folder of the tree, or gives null when it's on a network or FUSE file system, by its statfs type, or
  // holds more folders than the watches left.
  public static async openAsync(folder: string, note: (path: string | null) => void, lose: () => void, watchesLeft: number, queueLimit: number,
    fileSystemType: number): Promise<TreeWatch | null> {
    if (Resources.remoteFileSystemTypes.includes(fileSystemType >>> 0))
      return null;
    const tree = new TreeWatch(folder, note, lose, queueLimit);
    const folders = await tree.listAsync("");
    if (folders.length > watchesLeft)
      return null;
    try {
      for (const name of folders)
        tree.add(name);
    }
    catch (error) {
      tree.close();
      if (Failures.hasCode(error, Resources.noWatchesLeftCodes))
        return null;
      throw error;
    }
    TreeWatch.open.add(tree);
    return tree;
  }

  public close(): void {
    TreeWatch.open.delete(this);
    this.stop.abort();
    for (const watcher of this.watchers.values())
      watcher.close();
    this.watchers.clear();
  }

  // The folder and every folder under it, but a repository's .git.
  private async listAsync(start: string): Promise<string[]> {
    const folders: string[] = [];
    for (let level = [start]; level.length > 0;) {
      folders.push(...level);
      const children = await Promise.all(level.map(async t => (await readdir(path.join(this.folder, t), { withFileTypes: true }))
        .filter(u => u.isDirectory() && !RepositoryName.matches(u.name)).map(u => TreeWatch.join(t, u.name))));
      level = children.flat();
    }
    return folders;
  }

  private add(folder: string): void {
    const watcher = watch(path.join(this.folder, folder), { persistent: false }, (event, name) => this.noteChange(folder, event, name));
    watcher.on("error", () => this.follow(this.loseAsync(folder)));
    this.watchers.set(folder, watcher);
  }

  private noteChange(folder: string, event: string, name: string | null): void {
    if (TreeWatch.isOverflowing(this.burstLimit)) {
      for (const tree of [...TreeWatch.open])
        tree.end();
      return;
    }
    if (Object.isNull(name) || path.isAbsolute(name)) {
      this.note(null);
      return;
    }
    const changed = TreeWatch.join(folder, name);
    this.note(changed);
    if (event === Resources.renameEvent && !RepositoryName.matches(name))
      this.follow(this.serially(() => this.settleAsync(changed)));
  }

  // A name that comes or goes: a folder that came is watched with everything under it, and one that went is let go; a
  // watch closed meanwhile adds nothing.
  private async settleAsync(changed: string): Promise<void> {
    const isFolder = await stat(path.join(this.folder, changed)).then(t => t.isDirectory(), () => false);
    const folders = isFolder ? await this.listAsync(changed) : [];
    if (this.stop.signal.aborted)
      return;
    if (!isFolder)
      this.forget(changed);
    for (const folder of folders.filter(t => !this.watchers.has(t)))
      this.add(folder);
  }

  // A folder whose watch fails while it's still there could hide a change; one that went is let go with what it held.
  private async loseAsync(folder: string): Promise<void> {
    if (await stat(path.join(this.folder, folder)).then(() => true, () => false))
      this.end();
    else
      this.forget(folder);
  }

  private forget(gone: string): void {
    for (const [folder, watcher] of this.watchers)
      if (folder === gone || folder.startsWith(`${gone}${Resources.relativePathSeparator}`)) {
        watcher.close();
        this.watchers.delete(folder);
      }
  }

  private serially(work: () => Promise<void>): Promise<void> {
    const run = this.adds.then(work);
    this.adds = run.catch(() => undefined);
    return run;
  }

  private follow(work: Promise<void>): void {
    work.catch(() => this.end());
  }

  private end(): void {
    this.close();
    this.lose();
  }

  // libuv reads the process's whole inotify queue in one turn of the event loop and drops the queue's overflow event, as
  // it belongs to no watch, so a turn that brings close to the queue's limit may have lost changes: every tree watch
  // ends, since they share the queue.
  private static isOverflowing(limit: number): boolean {
    if (TreeWatch.burst === 0)
      setImmediate(() => {
        TreeWatch.burst = 0;
      });
    TreeWatch.burst++;
    return TreeWatch.burst >= limit;
  }

  private static join(folder: string, name: string): string {
    return folder === "" ? name : `${folder}${Resources.relativePathSeparator}${name}`;
  }
}
