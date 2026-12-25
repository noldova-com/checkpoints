/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { ICleanups } from "./i-cleanups.fixture.ts";
import type { PreparedFolder } from "./prepared-folder.fixture.ts";

/** Prepared folders that tests running side by side take in turn: as many as run at once, each used by one test at a time. A test that fails doesn't give its folder back, so it can't fail the next one. */
export class PreparedFolders {
  private readonly cleanups: (() => Promise<void>)[] = [];
  private readonly free: PreparedFolder[] = [];
  private readonly prepareAsync: (t: ICleanups) => Promise<PreparedFolder>;

  public constructor(prepareAsync: (t: ICleanups) => Promise<PreparedFolder>) {
    this.prepareAsync = prepareAsync;
  }

  public async useAsync(testAsync: (folder: PreparedFolder) => Promise<void>): Promise<void> {
    const folder = this.free.pop() ?? await this.prepareAsync({ after: cleanUpAsync => void this.cleanups.push(cleanUpAsync) });
    await testAsync(folder);
    this.free.push(folder);
  }

  public async disposeAsync(): Promise<void> {
    for (const cleanUpAsync of this.cleanups)
      await cleanUpAsync();
  }
}
