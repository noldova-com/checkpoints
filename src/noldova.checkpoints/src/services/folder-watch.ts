/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { CaptureMode } from "@noldova/checkpoints.protocol";

import type { WatchHandle } from "../models/watch-opener.ts";
import { WatchedChanges } from "../models/watched-changes.ts";
import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { RepositoryName } from "./repository-name.ts";

// What changed in a folder since the checkpoint whose capture last walked it, while the watch has run unbroken since
// before that walk.
export class FolderWatch {
  private base: string | null = null;
  private baseMode: CaptureMode | null = null;
  private readonly changed: Set<string> = new Set();
  private closing: Promise<string | null> = Promise.resolve(null);
  private failure: string | null = null;
  private handle: WatchHandle | null = null;
  private isLost: boolean = false;
  private isWalkMissed: boolean = false;
  private sinceWalk: Set<string> | null = null;
  public readonly folder: string;

  public constructor(folder: string) {
    this.folder = folder;
  }

  public get isLive(): boolean {
    return !this.isLost;
  }

  // Why the watch ended on its own, or null while it runs or when the module ended it.
  public get endReason(): string | null {
    return this.failure;
  }

  public attach(handle: WatchHandle): void {
    this.handle = handle;
    if (this.isLost)
      this.closing = FolderWatch.closeAsync(handle);
  }

  // Starts collecting what changes from now on, as a capture's walk starts.
  public begin(): void {
    this.sinceWalk = new Set();
    this.isWalkMissed = false;
  }

  // Takes the capture's checkpoint as the base once its index is written: a whole capture holds the folder as it walked
  // it, so only what changed since its walk began differs; one of given paths or with a turn's start keeps earlier copies
  // or paths it didn't walk, so what differed before still may, and with no earlier base nothing is known. One of
  // given paths in another mode than the base leaves no base, since the rest of the folder was walked in the base's mode,
  // which leaves out other paths. A capture whose walk a missed change may have passed takes no base.
  public keep(checkpoint: string, isWhole: boolean, mode: CaptureMode): void {
    const since = this.sinceWalk ?? new Set<string>();
    const isMissed = this.isWalkMissed;
    this.end();
    if (this.isLost || isMissed || (!isWhole && Object.isNull(this.base)))
      return;
    if (!isWhole && mode !== this.baseMode) {
      this.forget();
      return;
    }
    if (isWhole)
      this.changed.clear();
    for (const path of since)
      this.changed.add(path);
    this.base = checkpoint;
    this.baseMode = mode;
  }

  // Ends a capture that took no checkpoint; what changed meanwhile is already among the changes.
  public end(): void {
    this.sinceWalk = null;
    this.isWalkMissed = false;
  }

  public async flushAsync(): Promise<void> {
    await this.handle?.flushAsync();
  }

  public changes(): WatchedChanges | null {
    return this.isLost || Object.isNull(this.base) ? null : new WatchedChanges(this.base, [...this.changed]);
  }

  // A change with no path says changes may have been missed, and a change to an ignore file, or to a repository's .git
  // itself, which comes or goes, changes what other paths the rules leave out, which the changed paths can't follow:
  // either way nothing is known since the base until a whole capture walks the folder again, and the watch goes on, so
  // that capture names its base again. A change inside a repository's .git is never part of a checkpoint.
  public note(path: string | null): void {
    if (this.isLost)
      return;
    if (Object.isNull(path)) {
      this.forget();
      return;
    }
    const names = path.split(Resources.relativePathSeparator);
    const name = path.slice(path.lastIndexOf(Resources.relativePathSeparator) + 1);
    if (name === Resources.ignoreFileName || RepositoryName.matches(name)) {
      this.forget();
      return;
    }
    if (names.some(t => RepositoryName.matches(t)))
      return;
    this.changed.add(path);
    this.sinceWalk?.add(path);
  }

  // Ends the watch, as its daemon does when it exits or can't be read, with why.
  public fail(reason: string): void {
    if (this.isLost)
      return;
    this.failure = reason;
    this.lose();
  }

  public lose(): void {
    this.isLost = true;
    this.base = null;
    this.changed.clear();
    this.closing = Object.isNull(this.handle) ? this.closing : FolderWatch.closeAsync(this.handle);
    this.handle = null;
  }

  // Once its handle has closed, so a watch started after it on the same store finds its daemon gone: why closing it
  // failed, such as a link's folder that couldn't be removed, or null.
  public async closedAsync(): Promise<string | null> {
    return await this.closing;
  }

  // A handle that fails to close has still stopped its daemon, so a watch started after it still starts; the failure goes
  // to the one that waits for the close, which logs it.
  private static async closeAsync(handle: WatchHandle): Promise<string | null> {
    try {
      await handle.close();
      return null;
    }
    catch (error) {
      return Failures.messageOf(error);
    }
  }

  private forget(): void {
    this.base = null;
    this.changed.clear();
    this.isWalkMissed = !Object.isNull(this.sinceWalk);
  }
}
