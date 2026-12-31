/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";

import { JournalFieldMissingException } from "../exceptions/journal-field-missing.exception.ts";
import { Resources } from "../resources.ts";
import { StoreFormat } from "../services/store-format.ts";
import type { DeviceChange } from "./device-change.ts";
import { JournalRecordType } from "./journal-record-type.ts";
import { RestoreScript } from "./restore-script.ts";

export class JournalRecord {
  public static readonly Applying: JournalRecord = new JournalRecord(JournalRecordType.Applying, null, null, null, null, null, null);
  public static readonly Cleaning: JournalRecord = new JournalRecord(JournalRecordType.Cleaning, null, null, null, null, null, null);
  public static readonly RollingBack: JournalRecord = new JournalRecord(JournalRecordType.RollingBack, null, null, null, null, null, null);

  private static readonly FIELDS: readonly string[] = [
    Resources.typeField, Resources.scriptField, Resources.stepField, Resources.pathField, Resources.fromField, Resources.fileIdField,
    Resources.checkpointField
  ];

  public readonly checkpoint: string | null;
  public readonly fileId: string | null;
  public readonly from: string | null;
  public readonly path: string | null;
  public readonly script: RestoreScript | null;
  public readonly step: number | null;
  public readonly type: JournalRecordType;

  private constructor(
    type: JournalRecordType,
    script: RestoreScript | null,
    step: number | null,
    path: string | null,
    from: string | null,
    fileId: string | null,
    checkpoint: string | null) {
    this.checkpoint = checkpoint;
    this.fileId = fileId;
    this.from = from;
    this.path = path;
    this.script = script;
    this.step = step;
    this.type = type;
  }

  // The record that a restore begins to change the folder, with what tells its mark there from any other file.
  public static applying(mark: string): JournalRecord {
    return new JournalRecord(JournalRecordType.Applying, null, null, null, null, mark, null);
  }

  public static begin(script: RestoreScript): JournalRecord {
    return new JournalRecord(JournalRecordType.Begin, script, null, null, null, null, null);
  }

  public static keeping(checkpoint: string): JournalRecord {
    return new JournalRecord(JournalRecordType.Keeping, null, null, null, null, null, checkpoint);
  }

  public static ofStep(type: JournalRecordType, step: number): JournalRecord {
    return new JournalRecord(type, null, step, null, null, null, null);
  }

  public static ofFile(type: JournalRecordType, step: number, fileId: string): JournalRecord {
    return new JournalRecord(type, null, step, null, null, fileId, null);
  }

  // The record of a file's copy: of the type that made it once it is there, still empty, and that all of it is written after that.
  public static ofCopy(type: JournalRecordType, step: number, fileId: string, isFinished: boolean): JournalRecord {
    return JournalRecord.ofFile(isFinished ? JournalRecordType.Copied : type, step, fileId);
  }

  public static ofPath(type: JournalRecordType, path: string): JournalRecord {
    return new JournalRecord(type, null, null, path, null, null, null);
  }

  public static movedOut(path: string, fileId: string): JournalRecord {
    return new JournalRecord(JournalRecordType.MovedOut, null, null, path, null, fileId, null);
  }

  public static renamed(path: string, from: string): JournalRecord {
    return new JournalRecord(JournalRecordType.Renamed, null, null, path, from, null, null);
  }

  // The record that the restore made a folder, once it is there, by its file id. The one of the same type without an id says only that it is to.
  public static created(path: string, fileId: string): JournalRecord {
    return new JournalRecord(JournalRecordType.Created, null, null, path, null, fileId, null);
  }

  public static fromJson(value: unknown): JournalRecord {
    const reader = StoreFormat.read(value, Resources.journalRecordModel, JournalRecord.FIELDS);
    const type = JournalRecordType.fromJson(reader.readString(Resources.typeField));
    const script = reader.readValue(Resources.scriptField);
    return new JournalRecord(type, Object.isNull(script) ? null : RestoreScript.fromJson(script), StoreFormat.readNullableNumber(reader, Resources.stepField),
      reader.readNullableString(Resources.pathField), reader.readNullableString(Resources.fromField), reader.readNullableString(Resources.fileIdField),
      reader.readNullableString(Resources.checkpointField));
  }

  public isSameAs(other: JournalRecord): boolean {
    return this.type === other.type && this.step === other.step && this.path === other.path;
  }

  // The record with the ids its files have after their drive got another number. A mark holds no drive's number.
  public onDevice(change: DeviceChange): JournalRecord {
    const fileId = Object.isNull(this.fileId) || this.type === JournalRecordType.Applying ? this.fileId : change.apply(this.fileId);
    return new JournalRecord(this.type, this.script?.onDevice(change) ?? null, this.step, this.path, this.from, fileId, this.checkpoint);
  }

  public readCheckpoint(): string {
    return JournalRecord.required(this.checkpoint, Resources.checkpointField);
  }

  public readFrom(): string {
    return JournalRecord.required(this.from, Resources.fromField);
  }

  public readPath(): string {
    return JournalRecord.required(this.path, Resources.pathField);
  }

  public readStep(): number {
    return JournalRecord.required(this.step, Resources.stepField);
  }

  public toJson(): JsonObject {
    return {
      [Resources.typeField]: this.type.toJson(),
      [Resources.scriptField]: Object.isNull(this.script) ? null : this.script.toJson(),
      [Resources.stepField]: this.step,
      [Resources.pathField]: this.path,
      [Resources.fromField]: this.from,
      [Resources.fileIdField]: this.fileId,
      [Resources.checkpointField]: this.checkpoint
    };
  }

  private static required<T>(value: T | null, field: string): T {
    if (Object.isNull(value))
      throw new JournalFieldMissingException(Resources.journalRecordModel, field);
    return value;
  }
}
