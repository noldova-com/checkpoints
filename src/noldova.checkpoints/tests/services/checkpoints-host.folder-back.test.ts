/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { rename } from "node:fs/promises";
import path from "node:path";
import { it } from "node:test";

import "@noldova/context.core";
import { CaptureOutcome, ListRequest } from "@noldova/checkpoints.protocol";

import type { JournalReading } from "../../src/models/journal-reading.ts";
import { FolderStore } from "../../src/models/folder-store.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { FolderAsk } from "../fixtures/folder-ask.fixture.ts";
import { OtherIdentity } from "../fixtures/other-identity.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { StoppedOther } from "../fixtures/stopped-other.fixture.ts";

it("answers FolderMissing when the folder was missing at its turn and is back before the call looks at it, half restored", async t => {
  for (const { name, missing, askAsync } of FolderAsk.all)
    await t.test(name, async u => {
      const { harness, plan, reference } = await StoppedOther.stopAsync(u);
      const now = await harness.snapshotAsync();
      const moved = path.join(harness.root, "moved");
      const { restoreFile } = new FolderStore(harness.context.moduleFolder, reference.identity);
      const { readAsync } = RestoreJournal.prototype;
      let returned = 0;
      u.mock.method(RestoreJournal.prototype, "readAsync", async function (this: RestoreJournal): Promise<JournalReading | null> {
        if (this.file === restoreFile && returned === 0) {
          returned++;
          await rename(moved, harness.folder);
        }
        return await readAsync.call(this);
      });
      await rename(harness.folder, moved);

      assert.equal(await askAsync(harness.service, reference, plan), missing);

      assert.deepEqual([returned, await harness.snapshotAsync()], [1, now]);
      assert.deepEqual((await harness.service.listAsync(new ListRequest(reference))).checkpoints.map(v => v.id), [plan.checkpoint]);
      const captured = await OtherIdentity.captureAsync(harness.service, harness.folder);
      assert.equal(captured.outcome, CaptureOutcome.Captured);
      assert.equal(await harness.fileTextAsync("a.txt"), "changed again");
      assert.deepEqual(await OtherIdentity.missedAsync(harness.service, harness.folder, captured), []);
      await RestoreFolder.of(harness).assertCleanAsync();
    });
});
