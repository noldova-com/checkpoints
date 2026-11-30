/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CheckpointsNames } from "@noldova/checkpoints.protocol";

describe("CheckpointsNames", { concurrency: true }, () => {
  it("names the service, and keys its brand by a symbol every copy of the protocol shares", () => {
    assert.deepEqual([CheckpointsNames.service, CheckpointsNames.serviceBrand], ["checkpoints.service", Symbol.for("noldova.checkpoints.service.v1")]);
  });
});
