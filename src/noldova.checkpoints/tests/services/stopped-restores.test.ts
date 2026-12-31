/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";

import { RestoreScript } from "../../src/models/restore-script.ts";
import { RestoreJournal } from "../../src/services/restore-journal.ts";
import { StoppedRestores } from "../../src/services/stopped-restores.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

describe("StoppedRestores", { concurrency: true }, () => {
  const rootAsync = async (t: TestContext): Promise<string> => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), "stopped-restores-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    await mkdir(path.join(root, "project"));
    return root;
  };

  it("tells a folder by its own id and its path without links, and no folder where there is a file or nothing, and fails when the system can't tell", async t => {
    const root = await rootAsync(t);
    await symlink(path.join(root, "project"), path.join(root, "link"), process.platform === "win32" ? "junction" : "dir");
    await writeFile(path.join(root, "a.txt"), "a");
    const place = await StoppedRestores.placeOfAsync(path.join(root, "project"));

    assert.equal(place?.path, path.join(root, "project"));
    assert.deepEqual(await StoppedRestores.placeOfAsync(path.join(root, "link")), place);
    assert.deepEqual([await StoppedRestores.placeOfAsync(path.join(root, "a.txt")), await StoppedRestores.placeOfAsync(path.join(root, "gone"))], [null, null]);
    await assert.rejects(StoppedRestores.placeOfAsync("a\0b"), { code: "ERR_INVALID_ARG_VALUE" });
  });

  it("finds the stores whose restore stopped in the folder, and none of its own, of a running one, without a journal or when no folder has a store", async t => {
    const root = await rootAsync(t);
    const place = await StoppedRestores.placeOfAsync(path.join(root, "project"));
    assert.ok(!Object.isNull(place));
    const running = path.join(root, "folders", "running");
    const stopped = new StoppedRestores(root, u => new RestoreJournal(u), async u => await Promise.resolve(u.folder !== running));
    assert.deepEqual(await stopped.findAsync(place, "own"), []);
    const script = new RestoreScript("r1", CheckpointsHarness.unknownId, CheckpointsHarness.unknownId, [], [], [], new Map([["", place.id]]));
    for (const name of ["own", "other", "running", "empty", "Not an identity"]) {
      await mkdir(path.join(root, "folders", name), { recursive: true });
      if (name !== "empty")
        await new RestoreJournal(path.join(root, "folders", name, "restore.json")).createAsync(script);
    }
    await writeFile(path.join(root, "folders", "file"), "");

    assert.deepEqual((await stopped.findAsync(place, "own")).map(u => u.identity), ["other"]);
  });

  it("finds a store whose journal names no folder only while a restore's own folder is there that no other journal names, its own neither", async t => {
    const root = await rootAsync(t);
    const place = await StoppedRestores.placeOfAsync(path.join(root, "project"));
    assert.ok(!Object.isNull(place));
    const stopped = new StoppedRestores(root, u => new RestoreJournal(u), async () => await Promise.resolve(true));
    const script = new RestoreScript("0123456789abcdef", CheckpointsHarness.unknownId, CheckpointsHarness.unknownId, [], [], [], new Map([["", place.id]]));
    for (const name of ["own", "broken"])
      await mkdir(path.join(root, "folders", name), { recursive: true });
    await new RestoreJournal(path.join(root, "folders", "own", "restore.json")).createAsync(script);
    await writeFile(path.join(root, "folders", "broken", "restore.json"), "not a record\n");
    const findAsync = async (): Promise<readonly string[]> => (await stopped.findAsync(place, "own")).map(u => u.identity);

    assert.deepEqual(await findAsync(), []);
    await mkdir(path.join(place.path, script.staging));
    assert.deepEqual(await findAsync(), []);
    await mkdir(path.join(place.path, ".~fedcba9876543210"));
    assert.deepEqual(await findAsync(), ["broken"]);
  });
});
