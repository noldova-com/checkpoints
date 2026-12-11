/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ReleaseFolderRequest, FolderReference } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("ReleaseFolderRequest", { concurrency: true }, () => {
  it("is the checkpoints.releaseFolder method", () => {
    assert.equal(ReleaseFolderRequest.method, "checkpoints.releaseFolder");
  });

  it("writes and reads its folder", () => {
    const request = new ReleaseFolderRequest(new FolderReference("project", "/work/project"));

    assert.deepEqual(request.toJson(), { folder: { identity: "project", path: "/work/project" } });
    assert.deepEqual(ReleaseFolderRequest.fromJson({ folder: { identity: "project", path: "/work/project" } }), request);
  });

  it("refuses JSON with another field or without its folder", () => {
    assert.throws(() => ReleaseFolderRequest.fromJson({ folder: { identity: "project", path: "/" }, checkpoint: "x" }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "ReleaseFolderRequest.checkpoint"));
    assert.throws(() => ReleaseFolderRequest.fromJson({}), new JsonException("The field is required.", "ReleaseFolderRequest.folder"));
  });

  it("refuses JSON missing any of its fields", () => {
    const json = { folder: { identity: "project", path: "/work/project" } };

    for (const field of Object.keys(json))
      assert.throws(() => ReleaseFolderRequest.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `ReleaseFolderRequest.${field}`));
  });
});
