/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { tmpdir } from "node:os";
import path from "node:path";

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { FsmonitorClient } from "./fsmonitor-client.ts";

// Where the watch reaches Git's fsmonitor daemon. A Unix socket's path holds at most 103 bytes on macOS and 107 on Linux,
// and a store's git dir in the app's data folder can be past that: Git reaches the socket from inside its folder, which
// Node can't, so the watch reaches it through a link in a folder only this user may enter, which it removes when it ends,
// or at once when the system refuses the link.
// The link's folder is in the user's temporary folder, or in /tmp when that is too deep for the link to fit.
export class FsmonitorEndpoint {
  private readonly linkFolder: string | null;
  public readonly path: string;

  public constructor(endpoint: string, linkFolder: string | null) {
    this.linkFolder = linkFolder;
    this.path = endpoint;
  }

  public static async openAsync(gitFolder: string, platform: string): Promise<FsmonitorEndpoint> {
    const endpoint = FsmonitorClient.pathOf(await DiskFiles.promises.realpath(gitFolder), platform);
    if (platform === Resources.windowsPlatform || Buffer.byteLength(endpoint) <= Resources.socketPathLimit)
      return new FsmonitorEndpoint(endpoint, null);
    const linkFolder = await DiskFiles.promises.mkdtemp(path.join(FsmonitorEndpoint.linkBaseOf(tmpdir()), Resources.socketLinkPrefix));
    const link = path.join(linkFolder, Resources.fsmonitorIpcFile);
    try {
      await DiskFiles.promises.symlink(endpoint, link);
    }
    catch (error) {
      await DiskFiles.promises.rm(linkFolder, { recursive: true, force: true });
      throw error;
    }
    return new FsmonitorEndpoint(link, linkFolder);
  }

  // The folder for the link: the user's temporary folder, or the system's own when a link in it would be past the limit
  // too, as with a TMPDIR deep in a build folder.
  public static linkBaseOf(temporary: string): string {
    const link = path.join(temporary, `${Resources.socketLinkPrefix}${Resources.temporarySuffixPattern}`, Resources.fsmonitorIpcFile);
    return Buffer.byteLength(link) <= Resources.socketPathLimit ? temporary : Resources.systemTemporaryFolder;
  }

  public async closeAsync(): Promise<void> {
    if (!Object.isNull(this.linkFolder))
      await DiskFiles.promises.rm(this.linkFolder, { recursive: true, force: true });
  }
}
