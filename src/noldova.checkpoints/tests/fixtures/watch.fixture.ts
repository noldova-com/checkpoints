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
  public readonly handles: CountedHandle[] = [];
  private note: (path: string | null) => void = () => undefined;

  public readonly open: WatchOpener = async (_git, _store, _folder, note) => {
    this.note = note;
    const handle = new CountedHandle();
    this.handles.push(handle);
    return await Promise.resolve(handle);
  };

  public change(...paths: readonly string[]): void {
    for (const path of paths)
      this.note(path);
  }

  // A change with no path, as the system's watch gives when it may have missed changes.
  public missChanges(): void {
    this.note(null);
  }
}

// A watch's handle that counts its closes, and gives the watch the paths it holds when flushed, as a system's watch
// gives what it has queued.
export class CountedHandle implements WatchHandle {
  public closed: number = 0;
  public readonly held: string[] = [];
  private readonly note: (path: string | null) => void;

  public constructor(note: (path: string | null) => void = () => undefined) {
    this.note = note;
  }

  public async close(): Promise<void> {
    this.closed++;
    await Promise.resolve();
  }

  public async flushAsync(): Promise<void> {
    for (const path of this.held.splice(0))
      this.note(path);
    await Promise.resolve();
  }
}
