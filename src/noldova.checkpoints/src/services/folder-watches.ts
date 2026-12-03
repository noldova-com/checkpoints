/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";

import type { FolderStore } from "../models/folder-store.ts";
import type { StoreWatchOpener } from "../models/watch-opener.ts";
import type { WatchedChanges } from "../models/watched-changes.ts";
import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { FolderWatch } from "./folder-watch.ts";

// One watch for each folder the module captures, started by its first capture and again by the next capture after it
// ends; a module that starts again has none until a capture.
export class FolderWatches {
  private readonly log: IModuleLog;
  private readonly open: StoreWatchOpener | null;
  private readonly watches: Map<string, FolderWatch> = new Map();

  public constructor(open: StoreWatchOpener | null, log: IModuleLog) {
    this.log = log;
    this.open = open;
  }

  // The watch a capture records into from before its walk, or null when the folder isn't watched; only a whole capture starts one.
  public async beginAsync(store: FolderStore, folder: string, isWhole: boolean): Promise<FolderWatch | null> {
    const running = this.watches.get(store.folder);
    const isRunning = running?.isLive === true && running.folder === folder;
    const t0 = performance.now();
    const watch = isRunning ? running : isWhole ? await this.startAsync(store, folder) : null;
    const t1 = performance.now();
    await watch?.flushAsync();
    process.stderr.write(`PROBE begin running=${String(isRunning)} start=${Math.round(t1 - t0)} flush=${Math.round(performance.now() - t1)}` + String.fromCharCode(10));
    watch?.begin();
    return watch;
  }

  // What changed since the watch's base, once the watch has taken what the system has for it.
  public async changesOfAsync(store: FolderStore, folder: string): Promise<WatchedChanges | null> {
    const watch = this.watches.get(store.folder);
    if (watch?.folder !== folder)
      return null;
    await watch.flushAsync();
    return watch.changes();
  }

  public close(store: FolderStore): void {
    this.watches.get(store.folder)?.lose();
    this.watches.delete(store.folder);
  }

  public closeAll(): void {
    for (const watch of this.watches.values())
      watch.lose();
    this.watches.clear();
  }

  private async startAsync(store: FolderStore, folder: string): Promise<FolderWatch | null> {
    this.close(store);
    if (Object.isNull(this.open))
      return null;
    const watch = new FolderWatch(folder);
    const handle = await this.open(store, folder, t => watch.note(t), () => watch.lose()).catch((error: unknown) => {
      this.log.write(Resources.formatWatchNotStarted(store.identity, Failures.messageOf(error)));
      return null;
    });
    if (Object.isNull(handle))
      return null;
    watch.attach(handle);
    this.watches.set(store.folder, watch);
    return watch;
  }
}
