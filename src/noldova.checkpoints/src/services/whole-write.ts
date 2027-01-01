/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FileHandle } from "node:fs/promises";

import { WriteStoppedException } from "../exceptions/write-stopped.exception.ts";

export class WholeWrite {
  // A write may take only the first of its bytes and report no error, as on a disk that fills up. `wrote` hears how many bytes each write took.
  public static async writeAsync(handle: FileHandle, bytes: Buffer, wrote: ((count: number) => void) | null = null): Promise<void> {
    let written = 0;
    while (written < bytes.length) {
      const { bytesWritten } = await handle.write(bytes, written);
      if (bytesWritten === 0)
        throw new WriteStoppedException(written, bytes.length);
      written += bytesWritten;
      wrote?.(bytesWritten);
    }
  }
}
