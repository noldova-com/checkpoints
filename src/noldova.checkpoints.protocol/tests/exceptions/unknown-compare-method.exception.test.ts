/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ProtocolException, UnknownCompareMethodException } from "@noldova/checkpoints.protocol";

describe("UnknownCompareMethodException", { concurrency: true }, () => {
  it("names the wire value that is no compare method", () => {
    const exception = new UnknownCompareMethodException("Paused");

    assert.equal(exception.name, "UnknownCompareMethodException");
    assert.equal(exception.message, "\"Paused\" is not a known compare method.");
    assert.equal(exception.value, "Paused");
    assert.equal(exception.cause, undefined);
    assert.ok(exception instanceof ProtocolException);
  });
});
