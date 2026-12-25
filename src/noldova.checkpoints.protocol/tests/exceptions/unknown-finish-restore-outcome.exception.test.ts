/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ProtocolException, UnknownFinishRestoreOutcomeException } from "@noldova/checkpoints.protocol";

describe("UnknownFinishRestoreOutcomeException", { concurrency: true }, () => {
  it("names the wire value that is no outcome of finishing a restore", () => {
    const exception = new UnknownFinishRestoreOutcomeException("Missing");

    assert.equal(exception.name, "UnknownFinishRestoreOutcomeException");
    assert.equal(exception.message, "\"Missing\" is not a known outcome of finishing a restore.");
    assert.equal(exception.value, "Missing");
    assert.equal(exception.cause, undefined);
    assert.ok(exception instanceof ProtocolException);
  });
});
