/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CaptureMode, Checkpoint } from "@noldova/checkpoints.protocol";

import { CheckpointIdSource } from "../../src/services/checkpoint-id-source.ts";
import { ManualClock } from "../fixtures/manual-clock.fixture.ts";

describe("CheckpointIdSource", { concurrency: true }, () => {
  it("gives UUIDs of version 7 whose first 48 bits are the millisecond they were taken", () => {
    const id = new CheckpointIdSource(new ManualClock(1_800_000_000_123)).next(null);
    const time = Number.parseInt(id.replaceAll("-", "").slice(0, 12), 16);

    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(time, 1_800_000_000_123);
    assert.doesNotThrow(() => new Checkpoint(id, new Date(), CaptureMode.EveryFile, null, []));
  });

  it("keeps ids in the order they were taken, however many fall in one millisecond", () => {
    const source = new CheckpointIdSource(new ManualClock());
    const ids = Array.from({ length: 5000 }, () => source.next(null));

    assert.deepEqual([...ids].sort(), ids);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("sorts an id after the folder's newest one from a clock that was ahead, its counter full or not, and by the clock once that is later", () => {
    const [ahead, full] = [new CheckpointIdSource(new ManualClock(1_800_000_600_000)).next(null), "01a3185c-7c00-7fff-8000-000000000000"];
    const ids = [ahead, full].map(t => new CheckpointIdSource(new ManualClock(1_800_000_000_000)).next(t));
    const later = new CheckpointIdSource(new ManualClock(1_800_000_700_000)).next(ahead);

    assert.deepEqual([[ahead, ids[0]].sort(), [full, ids[1]].sort()], [[ahead, ids[0]], [full, ids[1]]]);
    assert.match(ids[1] ?? "", /^01a3185c-7c01-7000-/u);
    assert.equal(Number.parseInt(later.replaceAll("-", "").slice(0, 12), 16), 1_800_000_700_000);
  });
});
