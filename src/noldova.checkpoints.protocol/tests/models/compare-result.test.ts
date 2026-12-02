/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Change, ChangeSide, ChangeStatus, CompareChangesMismatchException, CompareMethod, CompareOutcome, CompareResult, PathKind, UnknownCompareMethodException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("CompareResult", { concurrency: true }, () => {
  const change = new Change("a.txt", ChangeStatus.Added, null, new ChangeSide(PathKind.File, 1, true), null);

  it("writes and reads the changes a comparison found, and whether it walked the folder or took its changes from a watch", () => {
    const result = new CompareResult(CompareOutcome.Compared, [change]);
    const watched = new CompareResult(CompareOutcome.Compared, [change], CompareMethod.Watch);

    assert.deepEqual(result.toJson(), { outcome: "Compared", changes: [change.toJson()], method: "Walk" });
    assert.deepEqual(watched.toJson(), { outcome: "Compared", changes: [change.toJson()], method: "Watch" });
    assert.deepEqual(CompareResult.fromJson(result.toJson()), result);
    assert.equal(CompareResult.fromJson(watched.toJson()).method, CompareMethod.Watch);
  });

  it("reads a result without a method, as a module from before it sends, as a walk", () => {
    assert.equal(CompareResult.fromJson({ outcome: "Compared", changes: [] }).method, CompareMethod.Walk);
  });

  it("refuses a method it doesn't know", () => {
    assert.throws(() => CompareResult.fromJson({ outcome: "Compared", changes: [], method: "Guess" }), new UnknownCompareMethodException("Guess"));
  });

  it("writes and reads an outcome that compared nothing, with no changes", () => {
    assert.deepEqual(CompareResult.fromJson({ outcome: "CheckpointMissing", changes: [] }), new CompareResult(CompareOutcome.CheckpointMissing, []));
  });

  it("refuses changes when the outcome didn't compare", () => {
    assert.throws(() => new CompareResult(CompareOutcome.FolderMissing, [change]),
      new CompareChangesMismatchException(CompareOutcome.FolderMissing));
  });

  it("refuses JSON with another field", () => {
    assert.throws(() => CompareResult.fromJson({ outcome: "Compared", changes: [], unread: [] }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "CompareResult.unread"));
  });

  it("refuses JSON missing any of its required fields", () => {
    const json = { outcome: "CheckpointMissing", changes: [] };

    for (const field of Object.keys(json))
      assert.throws(() => CompareResult.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `CompareResult.${field}`));
  });
});
