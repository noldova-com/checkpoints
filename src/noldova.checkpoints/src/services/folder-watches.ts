/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { setImmediate } from "node:timers/promises";

import "@noldova/context.core";
import type { IModuleLog } from "@noldova/desktop.runtime";

import type { FolderStore } from "../models/folder-store.ts";
import type { WatchOpener } from "../models/watch-opener.ts";
import type { WatchedChanges } from "../models/watched-changes.ts";
import { Resources } from "../resources.ts";
import { Failures } from "./failures.ts";
import { FolderWatch } from "./folder-watch.ts";

// One watch for each folder the module captures, started by its first capture and again by the next capture after it
// ends; a module that starts again has none until a capture.
export class FolderWatches {
  private readonly log: IModuleLog;
  private readonly open: WatchOpener | null;
  private readonly watches: Map<string, FolderWatch> = new Map();

  public constructor(open: WatchOpener | null, log: IModuleLog) {
    this.log = log;
    this.open = open;
  }

  // The watch a capture records into from before its walk, or null when the folder isn't watched; only a whole capture starts one.
  public async beginAsync(store: FolderStore, folder: string, isWhole: boolean): Promise<FolderWatch | null> {
    const running = this.watches.get(store.folder);
    const isRunning = running?.isLive === true && running.folder === folder;
    const watch = isRunning ? running : isWhole ? await this.startAsync(store, folder) : null;
    watch?.begin();
    return watch;
  }

  // What changed since the watch's base, once the event loop has taken what the system already queued for the watch.
  public async changesOfAsync(store: FolderStore, folder: string): Promise<WatchedChanges | null> {
    const watch = this.watches.get(store.folder);
    if (watch?.folder !== folder)
      return null;
    await setImmediate();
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
    const handle = await this.open(folder, t => watch.note(t), () => watch.lose()).catch((error: unknown) => {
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
