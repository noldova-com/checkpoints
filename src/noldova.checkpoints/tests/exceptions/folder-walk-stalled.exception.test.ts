/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CheckpointsException, FolderWalkStalledException } from "../../src/api/index.ts";

describe("FolderWalkStalledException", { concurrency: true }, () => {
  it("keeps the folder and the limit, and says the walk stopped", () => {
    const error = new FolderWalkStalledException("/work/project", 60_000);

    assert.equal(error.name, "FolderWalkStalledException");
    assert.equal(error.message, "The walk of /work/project stopped: no file or folder in it answered within 60000 ms.");
    assert.equal(error.folder, "/work/project");
    assert.equal(error.milliseconds, 60_000);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof CheckpointsException);
  });
});
