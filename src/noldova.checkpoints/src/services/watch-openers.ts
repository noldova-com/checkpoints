/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { readdir, readFile, statfs } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";

import type { WatchOpener } from "../models/watch-opener.ts";
import { Resources } from "../resources.ts";
import { TreeWatch } from "./tree-watch.ts";

export class WatchOpeners {
  // Only Linux watches: inotify queues a change before the write returns, so one turn of the event loop gives a compare
  // every change made before it. Node can't flush macOS's FSEvents or Windows's ReadDirectoryChangesW, and the module
  // writes nothing into the person's folder to wait for, so there a compare could miss a write just made, and it walks.
  public static forPlatform(platform: string, procFolder: string = Resources.procFolder): WatchOpener | null {
    if (platform === Resources.linuxPlatform)
      return async (folder, note, lose) => await TreeWatch.openAsync(folder, note, lose, await WatchOpeners.readWatchesLeftAsync(procFolder),
        await WatchOpeners.readQueueLimitAsync(procFolder), (await statfs(folder)).type);
    return null;
  }

  // How many changes the system queues for an inotify descriptor before it drops the rest; one it can't read as a number
  // is none, so the first change ends the watch.
  public static async readQueueLimitAsync(procFolder: string = Resources.procFolder): Promise<number> {
    return await WatchOpeners.readCountAsync(path.join(procFolder, Resources.maxQueuedEventsFile));
  }

  // The inotify watches the user may still add: the system's limit for each user less those this process holds, since
  // another process's can't be counted without reading every process's descriptors; adding one past the limit fails, and
  // the tree watch then ends.
  public static async readWatchesLeftAsync(procFolder: string = Resources.procFolder): Promise<number> {
    const limit = await WatchOpeners.readCountAsync(path.join(procFolder, Resources.maxUserWatchesFile));
    const fdinfo = path.join(procFolder, Resources.ownFdinfoFolder);
    let held = 0;
    for (const name of await readdir(fdinfo)) {
      const text = await readFile(path.join(fdinfo, name), Resources.utf8Encoding).catch(() => "");
      held += text.split(Resources.lineFeed).filter(t => t.startsWith(Resources.inotifyWatchPrefix)).length;
    }
    return limit - held;
  }

  private static async readCountAsync(file: string): Promise<number> {
    const count = Number.parseInt(await readFile(file, Resources.utf8Encoding), 10);
    return Number.isNaN(count) ? 0 : count;
  }
}
