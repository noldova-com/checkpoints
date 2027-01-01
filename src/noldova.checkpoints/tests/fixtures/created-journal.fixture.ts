/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RestoreScript } from "../../src/models/restore-script.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";

/** A journal that does something once it is created, before the restore goes on. */
export class CreatedJournal extends RestoreJournal {
  private readonly afterAsync: () => Promise<void>;

  public constructor(file: string, after: () => Promise<void>) {
    super(file);
    this.afterAsync = after;
  }

  public override async createAsync(script: RestoreScript): Promise<void> {
    await super.createAsync(script);
    await this.afterAsync();
  }
}
