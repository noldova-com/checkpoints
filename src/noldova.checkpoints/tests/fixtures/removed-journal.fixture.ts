/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { RestoreJournal } from "../../src/services/restore-journal.ts";

// A journal that calls the test once it is removed, which is when its restore has ended.
export class RemovedJournal extends RestoreJournal {
  private readonly afterAsync: () => Promise<void>;

  public constructor(file: string, afterAsync: () => Promise<void>) {
    super(file);
    this.afterAsync = afterAsync;
  }

  public override async removeAsync(): Promise<void> {
    await super.removeAsync();
    await this.afterAsync();
  }
}
