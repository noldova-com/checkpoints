/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FinishRestoreRequest, FolderReference } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("FinishRestoreRequest", { concurrency: true }, () => {
  it("is the checkpoints.finishRestore method", () => {
    assert.equal(FinishRestoreRequest.method, "checkpoints.finishRestore");
  });

  it("writes and reads its folder", () => {
    const request = new FinishRestoreRequest(new FolderReference("project", "/work/project"));

    assert.deepEqual(request.toJson(), { folder: { identity: "project", path: "/work/project" } });
    assert.deepEqual(FinishRestoreRequest.fromJson({ folder: { identity: "project", path: "/work/project" } }), request);
  });

  it("refuses JSON with another field or without its folder", () => {
    assert.throws(() => FinishRestoreRequest.fromJson({ folder: { identity: "project", path: "/" }, checkpoint: "x" }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "FinishRestoreRequest.checkpoint"));
    assert.throws(() => FinishRestoreRequest.fromJson({}), new JsonException("The field is required.", "FinishRestoreRequest.folder"));
  });

  it("refuses JSON missing any of its fields", () => {
    const json = { folder: { identity: "project", path: "/work/project" } };

    for (const field of Object.keys(json))
      assert.throws(() => FinishRestoreRequest.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `FinishRestoreRequest.${field}`));
  });
});
