/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { appendFile, lstat, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, describe, it } from "node:test";

import "@noldova/context.core";
import type { RestorePlan } from "@noldova/checkpoints.protocol";

import { JournalRecordType } from "../../src/models/journal-record-type.ts";
import { JournalRecord } from "../../src/models/journal-record.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { RestorePaths } from "../../src/services/restore-paths.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HaltedJournal } from "../fixtures/halted-journal.fixture.ts";
import type { ICleanups } from "../fixtures/i-cleanups.fixture.ts";
import { LinkFixture } from "../fixtures/link.fixture.ts";
import { PreparedFolder } from "../fixtures/prepared-folder.fixture.ts";
import { PreparedFolders } from "../fixtures/prepared-folders.fixture.ts";
import { PreparedRestore } from "../fixtures/prepared-restore.fixture.ts";
import { RestoreFolder } from "../fixtures/restore-folder.fixture.ts";
import { ScriptedJournal } from "../fixtures/scripted-journal.fixture.ts";
import { ServiceSeams } from "../fixtures/service-seams.fixture.ts";

const withoutLinks = await LinkFixture.withoutLinksAsync();
const records = withoutLinks === false ? 22 : 19;
const hardLinks = 6;

const files = ["a.txt", "b.txt", "c/d.txt", "e", "e/f.txt", "g", "g/x.txt", "i.txt", "k/l.txt", "é/ü.txt", ...(withoutLinks === false ? ["n"] : [])];
const changes = ["edited", "untouched", "replaced", "deleted"];

describe("RestoreRunner, interrupted, on files changed since", { concurrency: 8 }, () => {
  const prepareAsync = async (t: ICleanups): Promise<PreparedFolder> => {
    const harness = await CheckpointsHarness.startAsync(t);
    const location = path.join(harness.folder, "n");
    if (withoutLinks === false)
      await symlink("saved", location, "file");
    const prepared = await PreparedRestore.prepareAsync(harness);
    if (withoutLinks === false) {
      await rm(location);
      await symlink("now", location, "file");
    }
    return new PreparedFolder(harness, prepared, await harness.snapshotAsync());
  };
  const folders = new PreparedFolders(prepareAsync);
  after(async () => await folders.disposeAsync());

  const contentsAsync = async (harness: CheckpointsHarness): Promise<ReadonlyMap<string, string>> =>
    new Map((await harness.snapshotAsync()).flatMap(([name, content]) => Object.isNull(content) || name.startsWith(".~") ? [] : [[name, content] as const]));

  // Changes one file as a person or another program would, or makes one where none is, and tells whether it did.
  const changeAsync = async (harness: CheckpointsHarness, name: string, change: string): Promise<boolean> => {
    const location = path.join(harness.folder, ...name.split("/"));
    const stats = await RestorePaths.lstatAsync(location);
    if (change === "untouched" || RestorePaths.isFolder(stats) || !RestorePaths.isFolder(await RestorePaths.lstatAsync(path.dirname(location))))
      return false;
    if (change === "deleted") {
      await rm(location, { force: true });
      return !Object.isNull(stats);
    }
    if (stats?.isSymbolicLink() === true) {
      await rm(location);
      await symlink(`${change} since`, location, "file");
    }
    else if (change === "edited")
      await appendFile(location, `${name}, edited since`);
    else {
      await writeFile(`${location}.new`, `${name}, replaced since`);
      await rename(`${location}.new`, location);
    }
    return true;
  };

  // Every change is made at every stop, to files that move on by one from a stop to the next.
  const checkAsync = async (folder: PreparedFolder, turn: number, isUndone: boolean, haltAsync: (harness: CheckpointsHarness, plan: RestorePlan) => Promise<void>): Promise<void> => {
    const { harness } = folder;
    const plan = await folder.planAsync();
    const now = await contentsAsync(harness);
    await haltAsync(harness, plan);
    const stopped = await contentsAsync(harness);
    const changed = new Set<string>();
    for (const [index, name] of files.entries())
      if (await changeAsync(harness, name, changes[(index + turn) % changes.length] ?? ""))
        changed.add(name);
    const since = await contentsAsync(harness);
    if (isUndone) {
      const journal = new RestoreJournal(path.join(harness.store, "restore.json"));
      await journal.readAsync();
      await journal.appendAsync(JournalRecord.RollingBack);
    }

    const restoredOf = (): number => harness.context.events.get("checkpoints.restored")?.length ?? 0;
    const restoredBefore = restoredOf();

    await harness.listAsync();

    await RestoreFolder.of(harness).assertCleanAsync();
    const after = await contentsAsync(harness);
    const isRestored = restoredOf() === restoredBefore + 1;
    assert.ok(!isRestored || !isUndone);
    for (const name of changed)
      if (since.has(name))
        assert.equal(after.get(name), since.get(name), `${name}, changed since the stop, stays as it is`);
    const kept = [...after].filter(([name]) => name.startsWith("Files not put back/"));
    for (const [name, content] of kept)
      assert.equal(content, now.get(name.slice(name.indexOf("/") + 1)), `${name} is what the restore had moved aside`);
    if (isRestored)
      return;
    for (const [name, content] of now)
      if (!changed.has(name) || stopped.get(name) !== content)
        assert.ok(after.get(name) === content || after.get(`Files not put back/${name}`) === content, `${name} from before the restore is there`);
  };

  it("stops at every record and hard link of a whole restore of these files", async t => {
    const { harness, prepared } = await prepareAsync(t);
    const plan = await harness.planAsync(prepared.checkpoint);
    let journal: ScriptedJournal | undefined;
    const service = await harness.createServiceAsync(ServiceSeams.system.withJournals(file => journal = new ScriptedJournal(file)));

    await harness.restoreAsync(plan, service);

    assert.deepEqual([journal?.appended.length, journal?.appended.at(-1)?.type], [records, JournalRecordType.Cleaning]);
    const placed = await Promise.all((await readdir(harness.folder, { recursive: true, withFileTypes: true })).filter(u => u.isFile()).map(u => lstat(path.join(u.parentPath, u.name))));
    assert.equal(placed.length, hardLinks);
  });

  for (let record = 1; record < records; record++) {
    it(`never loses a file edited, replaced, deleted or made since a stop before record ${record}, nor the one moved aside for it, as the restore finishes or is undone`, async () => {
      await folders.useAsync(async folder => {
        await checkAsync(folder, record, false, (harness, plan) => HaltedJournal.beforeAsync(harness, plan, record));
        await checkAsync(folder, record + 1, true, (harness, plan) => HaltedJournal.beforeAsync(harness, plan, record));
      });
    });
    if (record < records - 1)
      it(`never loses a file edited, replaced, deleted or made since a stop after record ${record}, nor the one moved aside for it, as the restore finishes or is undone`, async () => {
        await folders.useAsync(async folder => {
          await checkAsync(folder, record + 2, false, (harness, plan) => HaltedJournal.afterAsync(harness, plan, record));
          await checkAsync(folder, record + 3, true, (harness, plan) => HaltedJournal.afterAsync(harness, plan, record));
        });
      });
  }

  for (let links = 1; links <= hardLinks; links++)
    it(`never loses a file edited, replaced, deleted or made since a stop after hard link ${links}, nor the one moved aside for it, as the restore finishes or is undone`, async () => {
      await folders.useAsync(async folder => {
        await checkAsync(folder, links, false, (harness, plan) => HaltedJournal.afterLinkAsync(harness, plan, links));
        await checkAsync(folder, links + 1, true, (harness, plan) => HaltedJournal.afterLinkAsync(harness, plan, links));
      });
    });
});
