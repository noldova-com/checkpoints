/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DeleteStorageRequest, InvalidIdentityException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("DeleteStorageRequest", { concurrency: true }, () => {
  it("is the checkpoints.deleteStorage method", () => {
    assert.equal(DeleteStorageRequest.method, "checkpoints.deleteStorage");
  });

  it("writes and reads its identity", () => {
    const request = new DeleteStorageRequest("project");

    assert.deepEqual(request.toJson(), { identity: "project" });
    assert.deepEqual(DeleteStorageRequest.fromJson({ identity: "project" }), request);
  });

  it("refuses an identity that can't name a store", () => {
    assert.throws(() => new DeleteStorageRequest("../project"), new InvalidIdentityException("../project"));
    assert.throws(() => DeleteStorageRequest.fromJson({ identity: "Project" }), new InvalidIdentityException("Project"));
  });

  it("refuses JSON with another field, such as a path, or without its identity", () => {
    assert.throws(() => DeleteStorageRequest.fromJson({ identity: "project", path: "/work/project" }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "DeleteStorageRequest.path"));
    assert.throws(() => DeleteStorageRequest.fromJson({}), new JsonException("The field is required.", "DeleteStorageRequest.identity"));
  });
});
