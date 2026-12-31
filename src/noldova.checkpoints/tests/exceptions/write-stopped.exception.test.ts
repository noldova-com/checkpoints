/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CheckpointsException, WriteStoppedException } from "../../src/api/index.ts";

describe("WriteStoppedException", { concurrency: true }, () => {
  it("says how much of the content was written", () => {
    const error = new WriteStoppedException(3, 10);

    assert.equal(error.name, "WriteStoppedException");
    assert.equal(error.message, "The system took only 3 of the 10 bytes of one write to a file.");
    assert.equal(error.written, 3);
    assert.equal(error.length, 10);
    assert.equal(error.cause, undefined);
    assert.ok(error instanceof CheckpointsException);
  });
});
