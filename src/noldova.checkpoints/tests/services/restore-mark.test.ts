/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";

import { RestoreScript } from "../../src/models/restore-script.ts";
import { RestoreMark } from "../../src/services/restore-mark.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("RestoreMark", { concurrency: true }, () => {
  it("knows no folder again whose id the restore never recorded", async () => {
    const script = new RestoreScript("63d16b4e03773ddc", CheckpointsHarness.unknownId, CheckpointsHarness.unknownId, [], [], [], new Map());

    assert.equal(await RestoreMark.changeAsync(tmpdir(), script, []), null);
  });
});
