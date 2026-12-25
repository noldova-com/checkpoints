/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { link } from "node:fs/promises";

import type { RestorePlan } from "@noldova/checkpoints.protocol";

import type { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import type { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";
import { ServiceSeams } from "./service-seams.fixture.ts";

/** Stops a restore in this process, much sooner than a child process a test ends: from the stop on, its journal takes nothing, so the restore changes nothing more. */
export class HaltedJournal extends RestoreJournal {
  private static readonly HALTED: string = "halted";

  private readonly after: boolean;
  private readonly at: number;
  private readonly links: number;
  private appended: number;
  private isHalted: boolean;
  private linked: number;

  private constructor(file: string, at: number, after: boolean, links: number) {
    super(file);
    this.after = after;
    this.appended = 0;
    this.at = at;
    this.isHalted = false;
    this.linked = 0;
    this.links = links;
  }

  /** Stops before the journal takes the given record. */
  public static async beforeAsync(harness: CheckpointsHarness, plan: RestorePlan, record: number): Promise<void> {
    await HaltedJournal.haltAsync(harness, plan, file => new HaltedJournal(file, record, false, Number.POSITIVE_INFINITY));
  }

  /** Stops once the journal has the given record, before what the record names. */
  public static async afterAsync(harness: CheckpointsHarness, plan: RestorePlan, record: number): Promise<void> {
    await HaltedJournal.haltAsync(harness, plan, file => new HaltedJournal(file, record, true, Number.POSITIVE_INFINITY));
  }

  /** Stops once the given hard link is made, while the file it places still has its staged name too. */
  public static async afterLinkAsync(harness: CheckpointsHarness, plan: RestorePlan, links: number): Promise<void> {
    await HaltedJournal.haltAsync(harness, plan, file => new HaltedJournal(file, Number.POSITIVE_INFINITY, false, links));
  }

  public override async appendAsync(record: JournalRecord): Promise<void> {
    if (this.appended === this.at && !this.after)
      this.isHalted = true;
    this.throwIfHalted();
    await super.appendAsync(record);
    if (this.appended === this.at)
      this.isHalted = true;
    this.appended++;
    this.throwIfHalted();
  }

  public override async removeAsync(): Promise<void> {
    this.throwIfHalted();
    await super.removeAsync();
  }

  private static async haltAsync(harness: CheckpointsHarness, plan: RestorePlan, journalOf: (file: string) => HaltedJournal): Promise<void> {
    let journal: HaltedJournal | undefined;
    const linkAsync = async (...paths: Parameters<typeof link>): Promise<void> => {
      await link(...paths);
      journal?.countLink();
    };
    const service = await harness.createServiceAsync(ServiceSeams.system.withHardLink(linkAsync).withJournals(file => journal = journalOf(file)));
    await assert.rejects(harness.restoreAsync(plan, service), new Error(HaltedJournal.HALTED));
    await service.stopAsync();
    harness.clock.tick(1);
  }

  private countLink(): void {
    this.linked++;
    this.isHalted = this.linked === this.links;
    this.throwIfHalted();
  }

  private throwIfHalted(): void {
    if (this.isHalted)
      throw new Error(HaltedJournal.HALTED);
  }
}
