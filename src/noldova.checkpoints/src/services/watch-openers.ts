/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { statfs } from "node:fs/promises";

import "@noldova/context.core";

import type { WatchOpener } from "../models/watch-opener.ts";
import type { Clock } from "./clock.ts";
import { FsmonitorClient } from "./fsmonitor-client.ts";
import { FsmonitorEndpoint } from "./fsmonitor-endpoint.ts";
import { FsmonitorWatch } from "./fsmonitor-watch.ts";

export class WatchOpeners {
  // Git's fsmonitor daemon watches the folder on every system the shipped Git runs on. It's its own process with its own
  // inotify instance on Linux, so no other watch in the app's process can overflow its queue, and it flushes macOS's
  // FSEvents and Windows's ReadDirectoryChangesW, which Node can't, before it answers.
  public static forPlatform(platform: string, clock: Clock): WatchOpener {
    // The folder's file system is read before the endpoint opens, so a folder that can't be read leaves no link behind.
    return async (git, store, folder, note, lose) => {
      const fileSystemType = (await statfs(folder)).type;
      return await FsmonitorWatch.openAsync(async () => await git.startDaemonAsync(store, folder), await FsmonitorEndpoint.openAsync(store.gitFolder, platform),
        async (endpoint, token) => await FsmonitorClient.queryAsync(endpoint, token), note, lose, clock, fileSystemType);
    };
  }
}
