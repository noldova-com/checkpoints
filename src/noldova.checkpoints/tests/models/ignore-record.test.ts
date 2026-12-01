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

import { IgnoreRecord } from "../../src/models/ignore-record.ts";

describe("IgnoreRecord", { concurrency: true }, () => {
  it("writes whether letter case was ignored and the nested repositories' folders, and reads them back", () => {
    const record = new IgnoreRecord(true, ["vendor/lib"]);
    const read = IgnoreRecord.fromJson(record.toJson(), 5);

    assert.deepEqual(record.toJson(), { ignoresCase: true, repositoryFolders: ["vendor/lib"], paths: null });
    assert.deepEqual([read.ignoresCase, read.repositoryFolders, read.paths], [true, ["vendor/lib"], null]);
  });

  it("writes the paths its rules hold for, as its own copy, and reads them back", () => {
    const paths = ["src", "a.txt"];
    const record = new IgnoreRecord(false, [], paths);
    paths.push("b.txt");

    assert.deepEqual(record.toJson(), { ignoresCase: false, repositoryFolders: [], paths: ["src", "a.txt"] });
    assert.deepEqual(IgnoreRecord.fromJson(record.toJson(), 5).paths, ["src", "a.txt"]);
  });

  it("reads a record of format version 4 as rules for the whole folder", () => {
    assert.equal(IgnoreRecord.fromJson({ ignoresCase: false, repositoryFolders: [] }, 4).paths, null);
  });

  it("refuses a record whose ignoresCase isn't true or false", () => {
    assert.throws(() => IgnoreRecord.fromJson({ ignoresCase: "yes", repositoryFolders: [], paths: null }, 5),
      new JsonException("Expected a boolean.", "IgnoreRecord.ignoresCase"));
  });

  it("refuses a record whose repositories' folders aren't all text, or that holds another field", () => {
    assert.throws(() => IgnoreRecord.fromJson({ ignoresCase: false, repositoryFolders: [1], paths: null }, 5), new JsonException("Expected a string.", "IgnoreRecord.repositoryFolders.0"));
    assert.throws(() => IgnoreRecord.fromJson({ ignoresCase: false, repositoryFolders: [], paths: null, other: 1 }, 5), new JsonException("The field is not part of this record, which accepts no unknown fields.", "IgnoreRecord.other"));
  });
});
