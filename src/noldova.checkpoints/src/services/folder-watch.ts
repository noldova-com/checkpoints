/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { WatchHandle } from "../models/watch-opener.ts";
import { WatchedChanges } from "../models/watched-changes.ts";
import { Resources } from "../resources.ts";
import { RepositoryName } from "./repository-name.ts";

// What changed in a folder since the checkpoint whose capture last walked it, while the watch has run unbroken since
// before that walk.
export class FolderWatch {
  private base: string | null = null;
  private readonly changed: Set<string> = new Set();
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

  public attach(handle: WatchHandle): void {
    this.handle = handle;
    if (this.isLost)
      handle.close();
  }

  // Starts collecting what changes from now on, as a capture's walk starts.
  public begin(): void {
    this.sinceWalk = new Set();
    this.isWalkMissed = false;
  }

  // Takes the capture's checkpoint as the base once its index is written: a whole capture holds the folder as it walked
  // it, so only what changed since its walk began differs; one of given paths or with a turn's start keeps earlier copies
  // or paths it didn't walk, so what differed before still may, and with no earlier base nothing is known. A capture
  // whose walk a missed change may have passed takes no base.
  public keep(checkpoint: string, isWhole: boolean): void {
    const since = this.sinceWalk ?? new Set<string>();
    const isMissed = this.isWalkMissed;
    this.end();
    if (this.isLost || isMissed || (!isWhole && Object.isNull(this.base)))
      return;
    if (isWhole)
      this.changed.clear();
    for (const path of since)
      this.changed.add(path);
    this.base = checkpoint;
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

  // A change with no path says changes may have been missed: nothing is known since the base until a whole capture walks
  // the folder again, and the watch goes on. A change to an ignore file, or to a repository's .git itself, which comes or
  // goes, changes what other paths the rules leave out and can't be followed, so the watch ends; a change inside a
  // repository's .git is never part of a checkpoint.
  public note(path: string | null): void {
    if (this.isLost)
      return;
    if (Object.isNull(path)) {
      this.forget();
      return;
    }
    const names = path.split(Resources.relativePathSeparator);
    const name = names.at(-1) ?? "";
    if (name === Resources.ignoreFileName || RepositoryName.matches(name)) {
      process.stderr.write(`PROBE lose at ${path}` + String.fromCharCode(10));
      this.lose();
      return;
    }
    if (names.some(t => RepositoryName.matches(t)))
      return;
    this.changed.add(path);
    this.sinceWalk?.add(path);
  }

  public lose(): void {
    this.isLost = true;
    this.base = null;
    this.changed.clear();
    this.handle?.close();
    this.handle = null;
  }

  private forget(): void {
    this.base = null;
    this.changed.clear();
    this.isWalkMissed = !Object.isNull(this.sinceWalk);
  }
}
