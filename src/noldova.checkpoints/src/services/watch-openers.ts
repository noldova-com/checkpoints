/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { realpath, statfs } from "node:fs/promises";

import "@noldova/context.core";

import type { WatchOpener } from "../models/watch-opener.ts";
import { Resources } from "../resources.ts";
import type { Clock } from "./clock.ts";
import { FolderLimit } from "./folder-limit.ts";
import { FsmonitorClient } from "./fsmonitor-client.ts";
import { FsmonitorEndpoint } from "./fsmonitor-endpoint.ts";
import { FsmonitorWatch } from "./fsmonitor-watch.ts";

export class WatchOpeners {
  // Git's fsmonitor daemon watches the folder on every system the shipped Git runs on. It's its own process with its own
  // inotify instance on Linux, so no other watch in the app's process can overflow its queue, and it flushes macOS's
  // FSEvents and Windows's ReadDirectoryChangesW, which Node can't, before it answers.
  public static forPlatform(platform: string, clock: Clock): WatchOpener {
    // The folder's file system and the real paths of the store's Git folder and of the folder are read before the endpoint
    // opens, so a folder that can't be read, or goes away, leaves no link behind. The daemon is given the real paths: on
    // macOS the system's events name a path through a link, such as /var for /private/var, by its real path, so the daemon
    // given the link never sees its cookie file's event and answers that anything may have changed to every query.
    const limit = new FolderLimit(clock);
    return async (git, store, folder, note, lose) => {
      const fileSystemType = (await limit.runAsync(folder, Resources.neverCancelled, () => statfs(folder))).type;
      const [gitFolder, workTree] = await limit.runAsync(folder, Resources.neverCancelled, () => Promise.all([realpath(store.gitFolder), realpath(folder)]));
      return await FsmonitorWatch.openAsync(async () => await git.startDaemonAsync(store, gitFolder, workTree), await FsmonitorEndpoint.openAsync(gitFolder, platform),
        async (endpoint, token) => await FsmonitorClient.queryAsync(endpoint, token), note, lose, clock, fileSystemType);
    };
  }
}
