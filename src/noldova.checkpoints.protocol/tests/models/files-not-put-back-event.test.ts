/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FilesNotPutBack, FilesNotPutBackEvent, InvalidIdentityException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("FilesNotPutBackEvent", { concurrency: true }, () => {
  const json = { identity: "project-1", notPutBack: [{ folder: "Files not put back", paths: ["menu.html"] }, { folder: "Files not put back 2", paths: [] }] };

  it("writes and reads the folder's identity and what wasn't put back in it, and keeps its own copy of that", () => {
    const kept = [new FilesNotPutBack("Files not put back", ["menu.html"]), new FilesNotPutBack("Files not put back 2", [])];
    const event = new FilesNotPutBackEvent("project-1", kept);
    kept.length = 0;

    assert.deepEqual(event.toJson(), json);
    assert.deepEqual(FilesNotPutBackEvent.fromJson(json), event);
  });

  it("refuses an identity it can't take", () => {
    assert.throws(() => new FilesNotPutBackEvent("", []), new InvalidIdentityException(""));
  });

  it("refuses JSON with another field, or missing any of its fields", () => {
    assert.throws(() => FilesNotPutBackEvent.fromJson({ ...json, reason: "" }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "FilesNotPutBackEvent.reason"));
    for (const field of Object.keys(json))
      assert.throws(() => FilesNotPutBackEvent.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `FilesNotPutBackEvent.${field}`));
  });
});
