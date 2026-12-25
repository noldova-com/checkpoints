/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DeviceChange } from "../../src/models/device-change.ts";

describe("DeviceChange", { concurrency: true }, () => {
  it("is there only between two ids of one folder on a drive with another number", () => {
    const change = DeviceChange.between("7:42", "9:42");

    assert.deepEqual([change?.from, change?.to], ["7", "9"]);
    assert.deepEqual([DeviceChange.between("7:42", "7:42"), DeviceChange.between("7:42", "9:43"), DeviceChange.between("7:42", "7:43")], [null, null, null]);
  });

  it("gives a file on that drive its new id, and leaves one on another drive", () => {
    const change = new DeviceChange("7", "9");

    assert.deepEqual(["7:42", "77:42", "9:7", "8:42"].map(t => change.apply(t)), ["9:42", "77:42", "9:7", "8:42"]);
  });
});
