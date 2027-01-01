/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JournalRecord } from "./journal-record.ts";
import type { RestoreScript } from "./restore-script.ts";

export class JournalReading {
  public readonly isReadable: boolean;
  public readonly records: readonly JournalRecord[];

  public constructor(records: readonly JournalRecord[], isReadable: boolean) {
    this.isReadable = isReadable;
    this.records = [...records];
  }

  // The script of the first record, also when a later one can't be read: it still names the folder, though nothing may be done by it.
  public get begun(): RestoreScript | null {
    return this.records[0]?.script ?? null;
  }

  public get script(): RestoreScript | null {
    return this.isReadable ? this.begun : null;
  }
}
