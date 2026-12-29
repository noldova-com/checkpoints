/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import fs from "node:fs";

declare global {
  namespace NodeJS {
    interface BuiltInModule {
      "original-fs": typeof fs | undefined;
    }
  }
}

// The files as the disk holds them. In an Electron process Node's own file calls show an `.asar` file as a folder with the
// archive's content, and fail on one that is no archive, so there the module takes Electron's untouched `original-fs`. Only
// what the app ships, which may lie inside its own archive, is read with Node's calls.
export class DiskFiles {
  private static readonly DISK: typeof fs = process.getBuiltinModule("original-fs") ?? fs;

  public static get promises(): typeof fs.promises {
    return DiskFiles.DISK.promises;
  }

  public static createReadStream(location: string): fs.ReadStream {
    return DiskFiles.DISK.createReadStream(location);
  }
}
