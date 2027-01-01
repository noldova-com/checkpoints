/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { it } from "node:test";

import "@noldova/context.core";

import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { FailureFixture } from "../fixtures/failure.fixture.ts";
import { StoppedOther } from "../fixtures/stopped-other.fixture.ts";

it("answers HeldUp for a checkpoint, a restore and a preview while the other identity's journal can't be read", async t => {
  const stopped = await StoppedOther.stopAsync(t);
  t.mock.method(RestoreJournal.prototype, "peekAsync", async () => await Promise.reject(new FailureFixture("EIO: i/o error", "EIO")));

  await stopped.assertHeldAsync();
});
