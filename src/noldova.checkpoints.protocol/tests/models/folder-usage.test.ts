/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FolderUsage, InvalidFolderPathException, InvalidIdentityException, InvalidSizeException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("FolderUsage", { concurrency: true }, () => {
  it("writes and reads its identity, path and bytes", () => {
    const usage = new FolderUsage("project-7", "C:\\work\\project", 4096);

    assert.deepEqual(usage.toJson(), { identity: "project-7", path: "C:\\work\\project", bytes: 4096 });
    assert.deepEqual(FolderUsage.fromJson({ identity: "project-7", path: "C:\\work\\project", bytes: 4096 }), usage);
  });

  it("takes no path when the store can't say one, and no bytes", () => {
    const usage = new FolderUsage("a", null, 0);

    assert.deepEqual(usage.toJson(), { identity: "a", path: null, bytes: 0 });
    assert.deepEqual(FolderUsage.fromJson(usage.toJson()), usage);
  });

  it("says that a restore stopped only when one did", () => {
    const json = { identity: "a", path: "/", bytes: 1, isRestoreStopped: true };

    assert.deepEqual(new FolderUsage("a", "/", 1, true).toJson(), json);
    assert.deepEqual(FolderUsage.fromJson(json), new FolderUsage("a", "/", 1, true));
    assert.equal(FolderUsage.fromJson({ identity: "a", path: "/", bytes: 1 }).isRestoreStopped, false);
  });

  it("refuses an identity, a path or a size that isn't valid", () => {
    assert.throws(() => new FolderUsage("a_b", "/", 0), new InvalidIdentityException("a_b"));
    assert.throws(() => new FolderUsage("a", "project", 0), new InvalidFolderPathException("project"));
    for (const bytes of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN])
      assert.throws(() => new FolderUsage("a", "/", bytes), new InvalidSizeException(bytes));
  });

  it("refuses JSON with another field, a missing one, or bytes that aren't a number", () => {
    assert.throws(() => FolderUsage.fromJson({ identity: "a", path: "/", bytes: 0, time: "x" }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "FolderUsage.time"));
    assert.throws(() => FolderUsage.fromJson({ identity: "a", bytes: 0 }), new JsonException("The field is required.", "FolderUsage.path"));
    assert.throws(() => FolderUsage.fromJson({ identity: "a", path: "/", bytes: "0" }), new JsonException("Expected a number.", "FolderUsage.bytes"));
  });

  it("refuses JSON missing any of its fields", () => {
    const json = { identity: "project-7", path: "/work/project", bytes: 4096 };

    for (const field of Object.keys(json))
      assert.throws(() => FolderUsage.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `FolderUsage.${field}`));
  });
});
