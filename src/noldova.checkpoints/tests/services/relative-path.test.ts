/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { RelativePath } from "../../src/services/relative-path.ts";

describe("RelativePath", { concurrency: true }, () => {
  it("joins a name to a folder's path with \"/\", whatever the system's separator, and a name at the top stands alone", () => {
    assert.equal(RelativePath.join("", "a.txt"), "a.txt");
    assert.equal(RelativePath.join("src/lib", "a.txt"), "src/lib/a.txt");
  });

  it("gives the folder that holds a path, and \"\" for one at the top", () => {
    assert.equal(RelativePath.parentOf("src/lib/a.txt"), "src/lib");
    assert.equal(RelativePath.parentOf("a.txt"), "");
  });

  it("gives each folder the paths are under once, at every level, and none for a path at the top", () => {
    assert.deepEqual([...RelativePath.foldersAbove(["src/lib/a.txt", "src/lib/b.txt", "src/c.txt", "d.txt"])], ["src/lib", "src"]);
    assert.deepEqual([...RelativePath.foldersAbove([])], []);
  });

  it("tells the folder itself and what is in it from the rest, a longer name too", () => {
    assert.deepEqual(["src", "src/lib/a.txt", "src2/a.txt", "a.txt"].map(t => RelativePath.isWithin(t, "src")), [true, true, false, false]);
  });
});
