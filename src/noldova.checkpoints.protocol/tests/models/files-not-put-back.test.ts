/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FilesNotPutBack, InvalidRelativePathException } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("FilesNotPutBack", { concurrency: true }, () => {
  it("writes and reads the folder and the files in it, and keeps its own copy of them", () => {
    const paths = ["images/map.png", "menu.html"];
    const kept = new FilesNotPutBack("Files not put back", paths);
    paths.length = 0;

    assert.deepEqual(kept.toJson(), { folder: "Files not put back", paths: ["images/map.png", "menu.html"] });
    assert.deepEqual(FilesNotPutBack.fromJson({ folder: "Files not put back", paths: ["images/map.png", "menu.html"] }), kept);
  });

  it("names the restored folder itself as the current folder, and the files that stay in it", () => {
    const stayed = new FilesNotPutBack(".", ["menu.html"]);

    assert.deepEqual(FilesNotPutBack.fromJson(JSON.parse(JSON.stringify(stayed.toJson()))), stayed);
    assert.throws(() => new FilesNotPutBack(".", ["./menu.html"]), new InvalidRelativePathException("./menu.html"));
  });

  it("refuses a folder or a file whose path leaves the folder", () => {
    assert.throws(() => new FilesNotPutBack("../a", []), new InvalidRelativePathException("../a"));
    assert.throws(() => new FilesNotPutBack("a", ["b//c"]), new InvalidRelativePathException("b//c"));
  });

  it("refuses JSON with another field, or missing any of its fields", () => {
    const json = { folder: "Files not put back", paths: ["menu.html"] };

    assert.throws(() => FilesNotPutBack.fromJson({ ...json, count: 1 }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "FilesNotPutBack.count"));
    for (const field of Object.keys(json))
      assert.throws(() => FilesNotPutBack.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `FilesNotPutBack.${field}`));
  });
});
