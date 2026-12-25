/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { StopPoint } from "./stop-point.fixture.ts";

export class ScriptedJournal extends RestoreJournal {
  public static readonly stoppedLine: string = "stopped";

  private readonly afterAsync: (record: JournalRecord) => Promise<void>;
  private readonly stop: StopPoint;
  private readonly stoppedAsync: () => Promise<void>;

  public readonly appended: JournalRecord[] = [];

  public constructor(file: string, after: (record: JournalRecord) => Promise<void> = async () => undefined, stop: StopPoint = StopPoint.Never,
    stoppedAsync: () => Promise<void> = ScriptedJournal.waitForEndAsync) {
    super(file);
    this.afterAsync = after;
    this.stop = stop;
    this.stoppedAsync = stoppedAsync;
  }

  public override async appendAsync(record: JournalRecord): Promise<void> {
    if (this.stop.isBefore(this.appended.length))
      await this.stoppedAsync();
    await super.appendAsync(record);
    this.appended.push(record);
    await this.afterAsync(record);
    if (this.stop.isAfter(this.appended.length, record))
      await this.stoppedAsync();
  }

  public override async removeAsync(): Promise<void> {
    if (this.stop.onRemove)
      await this.stoppedAsync();
    await super.removeAsync();
  }

  /** Tells the test that the restore stopped, and waits for it to end this process. */
  private static async waitForEndAsync(): Promise<void> {
    process.stdin.resume();
    process.stdout.write(`${ScriptedJournal.stoppedLine}\n`);
    await new Promise<void>(() => undefined);
  }
}
