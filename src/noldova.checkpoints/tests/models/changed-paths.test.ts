/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ChangedPaths } from "../../src/models/changed-paths.ts";

describe("ChangedPaths", { concurrency: true }, () => {
  it("takes each changed file by its path in the folder from diff-tree's names, leaving out the record and the rules", () => {
    assert.deepEqual([ChangedPaths.parse("checkpoint.json\0files/a.txt\0rules/sub/.gitignore\0files/sub/new line\nname\0"), ChangedPaths.parse("")],
      [["a.txt", "sub/new line\nname"], []]);
  });
});
