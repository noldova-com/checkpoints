/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { JsonException } from "@noldova/context.json";

import { LargeFile } from "../../src/models/large-file.ts";

describe("LargeFile", { concurrency: true }, () => {
  it("writes and reads a large file's path, size, modification and change times in nanoseconds, and file id", () => {
    const json = new LargeFile("logs/run.jsonl", 21_000_000, 1_796_400_000_123_456_789n, 1_796_400_000_223_456_789n, "2049:77").toJson();
    const read = LargeFile.fromJson(json);

    assert.deepEqual(json, { path: "logs/run.jsonl", size: "21000000", modified: "1796400000123456789", changed: "1796400000223456789", fileId: "2049:77" });
    assert.deepEqual([read.path, read.size, read.modified, read.changed, read.fileId],
      ["logs/run.jsonl", 21_000_000, 1_796_400_000_123_456_789n, 1_796_400_000_223_456_789n, "2049:77"]);
  });

  it("is the same as another only with the same size, modification time, change time and file id", () => {
    const file = new LargeFile("a.bin", 20, 5n, 7n, "1:2");
    const others = [new LargeFile("a.bin", 20, 5n, 7n, "1:2"), new LargeFile("a.bin", 21, 5n, 7n, "1:2"), new LargeFile("a.bin", 20, 6n, 7n, "1:2"),
      new LargeFile("a.bin", 20, 5n, 8n, "1:2"), new LargeFile("a.bin", 20, 5n, 7n, "1:3")];

    assert.deepEqual(others.map(t => file.isSameAs(t)), [true, false, false, false, false]);
  });

  it("is settled before a time only while both its times are earlier", () => {
    const times = [new LargeFile("a.bin", 20, 5n, 7n, "1:2"), new LargeFile("a.bin", 20, 8n, 7n, "1:2"), new LargeFile("a.bin", 20, 5n, 8n, "1:2")];

    assert.deepEqual(times.map(t => t.isSettledBefore(8n)), [true, false, false]);
  });

  it("refuses a field it doesn't know", () => {
    assert.throws(() => LargeFile.fromJson({ path: "a", size: "1", modified: "2", changed: "3", fileId: "4:5", hash: "c" }),
      new JsonException("The field is not part of this record, which accepts no unknown fields.", "LargeFile.hash"));
  });
});
