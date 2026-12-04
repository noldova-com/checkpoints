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
  it("writes and reads a large file's path, size and modification time in nanoseconds", () => {
    const json = new LargeFile("logs/run.jsonl", 21_000_000, 1_796_400_000_123_456_789n).toJson();
    const read = LargeFile.fromJson(json);

    assert.deepEqual(json, { path: "logs/run.jsonl", size: "21000000", modified: "1796400000123456789" });
    assert.deepEqual([read.path, read.size, read.modified], ["logs/run.jsonl", 21_000_000, 1_796_400_000_123_456_789n]);
  });

  it("is the same as another only with the same size and modification time", () => {
    const file = new LargeFile("a.bin", 20, 5n);
    const others = [new LargeFile("a.bin", 20, 5n), new LargeFile("a.bin", 21, 5n), new LargeFile("a.bin", 20, 6n)];

    assert.deepEqual(others.map(t => file.isSameAs(t)), [true, false, false]);
  });

  it("refuses a field it doesn't know", () => {
    assert.throws(() => LargeFile.fromJson({ path: "a", size: "1", modified: "2", hash: "c" }),
      new JsonException("The field is not part of this record, which accepts no unknown fields.", "LargeFile.hash"));
  });
});
