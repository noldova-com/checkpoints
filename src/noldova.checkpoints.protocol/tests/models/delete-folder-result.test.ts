/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DeleteFolderOutcome, DeleteFolderResult, FilesNotPutBack, UnknownDeleteFolderOutcomeException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("DeleteFolderResult", { concurrency: true }, () => {
  it("writes and reads its outcome", () => {
    const result = new DeleteFolderResult(DeleteFolderOutcome.HeldUp);

    assert.deepEqual(result.toJson(), { outcome: "HeldUp" });
    assert.deepEqual(DeleteFolderResult.fromJson({ outcome: "HeldUp" }), result);
  });

  it("names what wasn't put back only when there is some", () => {
    const result = new DeleteFolderResult(DeleteFolderOutcome.Deleted, [new FilesNotPutBack("Files not put back", ["menu.html"])]);
    const json = { outcome: "Deleted", notPutBack: [{ folder: "Files not put back", paths: ["menu.html"] }] };

    assert.deepEqual(result.toJson(), json);
    assert.deepEqual(DeleteFolderResult.fromJson(json), result);
    assert.deepEqual(DeleteFolderResult.fromJson({ outcome: "Deleted" }).notPutBack, []);
  });

  it("names the folders left only when there are some", () => {
    const result = new DeleteFolderResult(DeleteFolderOutcome.Deleted, [], [".~0123456789abcdef"]);
    const json = { outcome: "Deleted", leftFolders: [".~0123456789abcdef"] };

    assert.deepEqual(result.toJson(), json);
    assert.deepEqual(DeleteFolderResult.fromJson(json), result);
    assert.deepEqual(DeleteFolderResult.fromJson({ outcome: "Deleted" }).leftFolders, []);
  });

  it("refuses JSON with another field or an unknown outcome", () => {
    assert.throws(() => DeleteFolderResult.fromJson({ outcome: "Deleted", bytes: 0 }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "DeleteFolderResult.bytes"));
    assert.throws(() => DeleteFolderResult.fromJson({ outcome: "Gone" }), new UnknownDeleteFolderOutcomeException("Gone"));
  });

  it("refuses JSON missing any of its fields", () => {
    const json = { outcome: "Deleted" };

    for (const field of Object.keys(json))
      assert.throws(() => DeleteFolderResult.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `DeleteFolderResult.${field}`));
  });
});
