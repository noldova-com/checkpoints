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

// One watch for each folder the module captures, started by its first capture and again by the next whole capture after
// it ends, that capture's included, as when its daemon stops answering as the capture asks it what changed; a module
// that starts again has none until a capture.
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
    const running = this.watches.get(store.identity);
    if (running?.folder === folder)
      await running.flushAsync();
    const isKept = running?.isLive === true && running.folder === folder;
    const watch = isKept ? running : isWhole ? await this.startAsync(store, folder) : null;
    if (!isKept)
      await watch?.flushAsync();
    watch?.begin();
    return watch;
  }

  // What changed since the watch's base, once the watch has taken what the system has for it.
  public async changesOfAsync(store: FolderStore, folder: string): Promise<WatchedChanges | null> {
    const watch = this.watches.get(store.identity);
    if (watch?.folder !== folder)
      return null;
    await watch.flushAsync();
    return watch.changes();
  }

  // Ends a store's watch and waits for its daemon to stop, logging why closing it failed.
  public async closeAsync(store: FolderStore): Promise<void> {
    const watch = this.watches.get(store.identity);
    this.watches.delete(store.identity);
    if (!Object.isUndefined(watch))
      await this.endAsync(store.identity, watch);
  }

  // Ends every watch as the module stops, waiting for each daemon to stop and logging why closing a watch failed.
  public async closeAllAsync(): Promise<void> {
    const ending: Promise<void>[] = [];
    for (const [identity, watch] of this.watches)
      ending.push(this.endAsync(identity, watch));
    this.watches.clear();
    await Promise.all(ending);
  }

  // Logs why the watch before ended on its own, and waits for its daemon to stop, since the store's git dir takes one
  // daemon at a time.
  private async startAsync(store: FolderStore, folder: string): Promise<FolderWatch | null> {
    const ended = this.watches.get(store.identity);
    const reason = ended?.endReason ?? null;
    if (!Object.isNull(reason))
      this.log.write(Resources.formatWatchEnded(store.identity, reason));
    await this.closeAsync(store);
    if (Object.isNull(this.open))
      return null;
    const watch = new FolderWatch(folder);
    const handle = await this.open(store, folder, t => watch.note(t), t => watch.fail(t)).catch((error: unknown) => {
      this.log.write(Resources.formatWatchNotStarted(store.identity, Failures.messageOf(error)));
      return null;
    });
    if (Object.isNull(handle))
      return null;
    watch.attach(handle);
    this.watches.set(store.identity, watch);
    return watch;
  }

  private async endAsync(identity: string, watch: FolderWatch): Promise<void> {
    watch.lose();
    const failure = await watch.closedAsync();
    if (!Object.isNull(failure))
      this.log.write(Resources.formatWatchNotClosed(identity, failure));
  }
}
