/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { createHash } from "node:crypto";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";

import "@noldova/context.core";
import { ProtocolException } from "@noldova/checkpoints.protocol";
import { JsonException, JsonReader } from "@noldova/context.json";

import { StoreException } from "../exceptions/store.exception.ts";
import { JournalReading } from "../models/journal-reading.ts";
import { JournalRecord } from "../models/journal-record.ts";
import type { RestoreScript } from "../models/restore-script.ts";
import { Resources } from "../resources.ts";
import { DiskFiles } from "./disk-files.ts";
import { Failures } from "./failures.ts";
import { FolderSync } from "./folder-sync.ts";
import { RestorePaths } from "./restore-paths.ts";

export class RestoreJournal {
  private static readonly FOLDERS: FolderSync = new FolderSync(process.platform);
  private readonly written: JournalRecord[] = [];

  public readonly file: string;

  public constructor(file: string) {
    this.file = file;
  }

  public get records(): readonly JournalRecord[] {
    return this.written;
  }

  public async appendAsync(record: JournalRecord): Promise<void> {
    const handle = await DiskFiles.promises.open(this.file, Resources.appendFlag);
    try {
      const { size } = await handle.stat();
      try {
        await RestoreJournal.writeWholeAsync(handle, RestoreJournal.lineOf(record));
        await handle.sync();
      }
      catch (error) {
        await RestoreJournal.truncateAsync(this.file, size);
        throw error;
      }
    }
    finally {
      await handle.close();
    }
    this.written.push(record);
  }

  public async createAsync(script: RestoreScript): Promise<void> {
    await this.replaceAsync([JournalRecord.begin(script)]);
  }

  // Writes the journal anew with these records in one rename, so a stop leaves the old one or the new one, whole.
  public async replaceAsync(records: readonly JournalRecord[]): Promise<void> {
    const temporary = `${this.file}${Resources.temporarySuffix}`;
    const handle = await DiskFiles.promises.open(temporary, Resources.writeFlag);
    try {
      await RestoreJournal.writeWholeAsync(handle, records.map(t => RestoreJournal.lineOf(t)).join(""));
      await handle.sync();
    }
    finally {
      await handle.close();
    }
    await DiskFiles.promises.rename(temporary, this.file);
    await RestoreJournal.syncFolderAsync(path.dirname(this.file));
    this.written.splice(0, this.written.length, ...records);
  }

  // Whether there is a journal, told without reading it, as a read cuts off a last record that a stop left unwhole.
  public async existsAsync(): Promise<boolean> {
    return !Object.isNull(await RestorePaths.lstatAsync(this.file));
  }

  public async readAsync(): Promise<JournalReading | null> {
    const reading = await this.scanAsync(async whole => await RestoreJournal.truncateAsync(this.file, whole));
    const records = reading?.isReadable === true ? reading.records : [];
    this.written.splice(0, this.written.length, ...records);
    return Object.isNull(reading) ? null : new JournalReading(records, reading.isReadable);
  }

  // What the journal holds, told without cutting off a last record that isn't whole, as another call may be writing it. One that can't be
  // read gives the records before the damaged one.
  public async peekAsync(): Promise<JournalReading | null> {
    return await this.scanAsync(async () => await Promise.resolve());
  }

  private async scanAsync(cutAsync: (whole: number) => Promise<void>): Promise<JournalReading | null> {
    const bytes = await DiskFiles.promises.readFile(this.file).catch((t: unknown) => {
      if (Failures.codeOf(t) === Resources.missingCode)
        return null;
      throw t;
    });
    if (Object.isNull(bytes))
      return null;

    const lines = bytes.toString(Resources.utf8Encoding).split(Resources.lineFeed).slice(0, -1);
    const records: JournalRecord[] = [];
    let whole = 0;
    for (const line of lines) {
      if (!RestoreJournal.isWhole(line)) {
        if (records.length === 0 || records.length + 1 < lines.length)
          return new JournalReading(records, false);
        break;
      }
      const record = RestoreJournal.parse(line);
      if (Object.isNull(record))
        return new JournalReading(records, false);
      records.push(record);
      whole += Buffer.byteLength(line) + 1;
    }
    if (whole < bytes.length)
      await cutAsync(whole);
    return new JournalReading(records, true);
  }

  public async removeAsync(): Promise<void> {
    await DiskFiles.promises.rm(this.file, { force: true });
    await DiskFiles.promises.rm(`${this.file}${Resources.temporarySuffix}`, { force: true });
  }

  public static async syncFolderAsync(folder: string): Promise<void> {
    await RestoreJournal.FOLDERS.syncAsync(folder);
  }

  private static async writeWholeAsync(handle: FileHandle, text: string): Promise<void> {
    const bytes = Buffer.from(text, Resources.utf8Encoding);
    for (let written = 0; written < bytes.length;)
      written += (await handle.write(bytes, written)).bytesWritten;
  }

  private static lineOf(record: JournalRecord): string {
    const json = JSON.stringify(record.toJson());
    return `${JSON.stringify({ [Resources.recordField]: record.toJson(), [Resources.sumField]: RestoreJournal.sumOf(json) })}${Resources.lineFeed}`;
  }

  private static isWhole(line: string): boolean {
    return Failures.recover(() => {
      const value = JsonReader.fromValue(JSON.parse(line), Resources.journalLineModel);
      return RestoreJournal.sumOf(JSON.stringify(value.readValue(Resources.recordField))) === value.readValue(Resources.sumField);
    }, t => t instanceof JsonException || t instanceof SyntaxError, false);
  }

  private static parse(line: string): JournalRecord | null {
    return Failures.recover(() => JournalRecord.fromJson(JsonReader.fromValue(JSON.parse(line), Resources.journalLineModel).readValue(Resources.recordField)),
      t => t instanceof StoreException || t instanceof ProtocolException || t instanceof JsonException, null);
  }

  private static sumOf(json: string): string {
    return createHash(Resources.sumAlgorithm).update(json).digest(Resources.hexEncoding);
  }

  private static async truncateAsync(file: string, length: number): Promise<void> {
    const handle = await DiskFiles.promises.open(file, Resources.readWriteFlag);
    try {
      await handle.truncate(length);
      await handle.sync();
    }
    finally {
      await handle.close();
    }
  }
}
