/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CompareMethod, UnknownCompareMethodException } from "@noldova/checkpoints.protocol";

describe("CompareMethod", { concurrency: true }, () => {
  it("writes and reads each method by its name", () => {
    const methods = [CompareMethod.Watch, CompareMethod.Walk];

    assert.deepEqual(methods.map(t => t.toJson()), ["Watch", "Walk"]);
    assert.deepEqual(methods.map(t => CompareMethod.fromJson(t.value)), methods);
  });

  it("refuses a name it doesn't know", () => {
    assert.throws(() => CompareMethod.fromJson("Guess"), new UnknownCompareMethodException("Guess"));
  });
});
