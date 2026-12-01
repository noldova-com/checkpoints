/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import type { WatchHandle, WatchOpener } from "../../src/models/watch-opener.ts";

// A watch a test tells of each change, as a system's watch would, so a test runs the same on every system.
export class WatchFixture {
  private note: (path: string | null) => void = () => undefined;

  public readonly open: WatchOpener = async (_folder, note) => {
    this.note = note;
    return await Promise.resolve({ close: () => undefined });
  };

  public change(...paths: readonly string[]): void {
    for (const path of paths)
      this.note(path);
  }
}

// A watch's handle that counts its closes.
export class CountedHandle implements WatchHandle {
  public closed: number = 0;

  public close(): void {
    this.closed++;
  }
}
