/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FilesNotPutBack, FinishRestoreOutcome, FinishRestoreResult, InvalidRelativePathException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("FinishRestoreResult", { concurrency: true }, () => {
  it("writes and reads its outcome, the paths in the way and what wasn't put back", () => {
    const result = new FinishRestoreResult(FinishRestoreOutcome.HeldUp, ["images/map.png"], [new FilesNotPutBack("Files not put back", ["menu.html"])]);
    const json = { outcome: "HeldUp", paths: ["images/map.png"], notPutBack: [{ folder: "Files not put back", paths: ["menu.html"] }] };

    assert.deepEqual(result.toJson(), json);
    assert.deepEqual(FinishRestoreResult.fromJson(json), result);
  });

  it("refuses a path that isn't inside the folder", () => {
    assert.throws(() => new FinishRestoreResult(FinishRestoreOutcome.HeldUp, ["../a.txt"], []), new InvalidRelativePathException("../a.txt"));
  });

  it("refuses JSON with another field, or missing any of its fields", () => {
    const json = { outcome: "Restored", paths: [], notPutBack: [] };

    assert.throws(() => FinishRestoreResult.fromJson({ ...json, bytes: 0 }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "FinishRestoreResult.bytes"));
    for (const field of Object.keys(json))
      assert.throws(() => FinishRestoreResult.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `FinishRestoreResult.${field}`));
  });
});
