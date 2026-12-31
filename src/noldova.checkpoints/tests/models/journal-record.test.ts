/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { JournalFieldMissingException, UnknownJournalRecordException } from "../../src/api/index.ts";
import { DeviceChange } from "../../src/models/device-change.ts";
import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreScript } from "../../src/models/restore-script.ts";

describe("JournalRecord", { concurrency: true }, () => {
  const script = new RestoreScript("r1", "01890a5d-ac96-774b-bcce-b302099a8057", "01890a5d-ac96-774b-bcce-b302099a8058", [], [], [], new Map());

  it("writes and reads each kind of record", () => {
    const records = [
      JournalRecord.begin(script),
      JournalRecord.Applying,
      JournalRecord.applying("42@1760000000"),
      JournalRecord.ofStep(JournalRecordType.Aside, 3),
      JournalRecord.ofPath(JournalRecordType.Created, "dir"),
      JournalRecord.created("dir", "1:8"),
      JournalRecord.renamed("docs", "Docs"),
      JournalRecord.ofFile(JournalRecordType.Placing, 4, "1:9"),
      JournalRecord.ofCopy(JournalRecordType.Placed, 4, "1:10", false),
      JournalRecord.ofCopy(JournalRecordType.Placed, 4, "1:10", true),
      JournalRecord.ofPath(JournalRecordType.Removing, "gone"),
      JournalRecord.Cleaning,
      JournalRecord.keeping("01890a5d-ac96-774b-bcce-b302099a8059"),
      JournalRecord.RollingBack,
      JournalRecord.ofPath(JournalRecordType.Made, "gone"),
      JournalRecord.ofFile(JournalRecordType.Made, 5, "1:11"),
      JournalRecord.ofFile(JournalRecordType.Returned, 6, "1:12"),
      JournalRecord.movedOut("Files not put back", "1:13")
    ];

    for (const record of records)
      assert.deepEqual(JournalRecord.fromJson(JSON.parse(JSON.stringify(record.toJson()))).toJson(), record.toJson());
    assert.deepEqual(JournalRecord.renamed("docs", "Docs").toJson(), { type: "Renamed", script: null, step: null, path: "docs", from: "Docs", fileId: null, checkpoint: null });
    assert.equal(JournalRecord.keeping("01890a5d-ac96-774b-bcce-b302099a8059").toJson()["checkpoint"], "01890a5d-ac96-774b-bcce-b302099a8059");
  });

  it("records a copy by the type that made it, and as copied once all of it is written", () => {
    assert.deepEqual([false, true].map(t => JournalRecord.ofCopy(JournalRecordType.Returned, 4, "1:10", t).toJson()),
      [JournalRecordType.Returned, JournalRecordType.Copied].map(t => JournalRecord.ofFile(t, 4, "1:10").toJson()));
  });

  it("names the same action by its type and its step or path, whatever its file id", () => {
    assert.ok(JournalRecord.ofFile(JournalRecordType.Placing, 4, "1:9").isSameAs(JournalRecord.ofStep(JournalRecordType.Placing, 4)));
    assert.ok(!JournalRecord.ofStep(JournalRecordType.Placing, 4).isSameAs(JournalRecord.ofStep(JournalRecordType.Aside, 4)));
    assert.ok(!JournalRecord.ofPath(JournalRecordType.Created, "a").isSameAs(JournalRecord.ofPath(JournalRecordType.Created, "b")));
  });

  it("reads the fields a record of its type holds, and fails naming one it lacks", () => {
    const renamed = JournalRecord.renamed("docs", "Docs");
    const aside = JournalRecord.ofStep(JournalRecordType.Aside, 3);
    const keeping = JournalRecord.keeping("01890a5d-ac96-774b-bcce-b302099a8059");

    assert.deepEqual([renamed.readPath(), renamed.readFrom(), aside.readStep(), keeping.readCheckpoint()], ["docs", "Docs", 3, "01890a5d-ac96-774b-bcce-b302099a8059"]);
    assert.throws(() => aside.readPath(), new JournalFieldMissingException("JournalRecord", "path"));
    assert.throws(() => aside.readFrom(), new JournalFieldMissingException("JournalRecord", "from"));
    assert.throws(() => renamed.readStep(), new JournalFieldMissingException("JournalRecord", "step"));
    assert.throws(() => renamed.readCheckpoint(), new JournalFieldMissingException("JournalRecord", "checkpoint"));
  });

  it("gives its files the ids they have once their drive got another number, and leaves a mark, which holds no drive's number", () => {
    const change = new DeviceChange("1", "2");
    const begun = new RestoreScript("r1", "01890a5d-ac96-774b-bcce-b302099a8057", "01890a5d-ac96-774b-bcce-b302099a8058", [], [], [], new Map([["", "1:5"]]));

    const moved = [JournalRecord.ofFile(JournalRecordType.Placing, 4, "1:9"), JournalRecord.applying("1:9"), JournalRecord.Cleaning, JournalRecord.movedOut("kept", "1:3")].map(t => t.onDevice(change));

    assert.deepEqual(moved.map(t => [t.type, t.step, t.path, t.fileId]),
      [[JournalRecordType.Placing, 4, null, "2:9"], [JournalRecordType.Applying, null, null, "1:9"], [JournalRecordType.Cleaning, null, null, null], [JournalRecordType.MovedOut, null, "kept", "2:3"]]);
    assert.deepEqual([...JournalRecord.begin(begun).onDevice(change).script?.folders ?? []], [["", "2:5"]]);
  });

  it("refuses a record of a type it doesn't know", () => {
    assert.throws(() => JournalRecord.fromJson({ ...JournalRecord.Applying.toJson(), type: "Kept" }), new UnknownJournalRecordException("Kept"));
  });
});
