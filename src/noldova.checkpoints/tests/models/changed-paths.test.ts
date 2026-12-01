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
  it("takes each changed file by its path in the folder, and notes a changed .gitignore, from diff-tree's names", () => {
    const changed = ChangedPaths.parse("checkpoint.json\0files/a.txt\0files/sub/new line\nname\0");
    const withRules = ChangedPaths.parse("files/a.txt\0rules/sub/.gitignore\0");

    assert.deepEqual([changed.files, changed.rulesChanged, withRules.files, withRules.rulesChanged, ChangedPaths.parse("").files],
      [["a.txt", "sub/new line\nname"], false, ["a.txt"], true, []]);
  });
});
