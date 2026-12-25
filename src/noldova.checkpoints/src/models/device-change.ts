/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

// The number a system gave a drive when it mounted it again. A file id holds that number, so the ids written down before name the
// same files under the old one.
export class DeviceChange {
  public readonly from: string;
  public readonly to: string;

  public constructor(from: string, to: string) {
    this.from = from;
    this.to = to;
  }

  // The change between two ids of one folder, or null when they are the same or name two folders.
  public static between(before: string, now: string): DeviceChange | null {
    const [from = "", own] = before.split(Resources.fileIdSeparator);
    const [to = "", ownNow] = now.split(Resources.fileIdSeparator);
    return from !== to && own === ownNow ? new DeviceChange(from, to) : null;
  }

  // The id a file has now, for the one it had. A file on another drive than the folder's keeps its id.
  public apply(fileId: string): string {
    const prefix = `${this.from}${Resources.fileIdSeparator}`;
    return fileId.startsWith(prefix) ? `${this.to}${Resources.fileIdSeparator}${fileId.slice(prefix.length)}` : fileId;
  }
}
