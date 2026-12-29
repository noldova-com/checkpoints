/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { UncountedPath } from "../../src/models/uncounted-path.ts";
import { RestoreScope } from "../../src/services/restore-scope.ts";

describe("UncountedPath", { concurrency: true }, () => {
  it("holds where a path is, its folder's repositories and the paths still to be looked for under it", () => {
    const repositories = new Set(["1:2"]);
    const scope = new RestoreScope(["src/a.txt"]);

    const uncounted = new UncountedPath("/folder/src", "src", repositories, scope);

    assert.deepEqual([uncounted.location, uncounted.path, uncounted.repositories, uncounted.scope], ["/folder/src", "src", repositories, scope]);
  });
});
