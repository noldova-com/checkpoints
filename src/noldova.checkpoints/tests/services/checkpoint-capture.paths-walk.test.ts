/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";
import { ChangeStatus } from "@noldova/checkpoints.protocol";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { ReadRecordFixture } from "../fixtures/read-record.fixture.ts";

const outside = /^(other|a\.txt|src\/c\.txt)(\/|$)/;

describe("A capture limited to paths", () => {
  it("reads only the given paths, the folders above them and their ignore files, and no other path of the folder", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("other/x.txt", "x");
    await harness.writeAsync("other/deep/y.txt", "y");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    await harness.writeAsync("src/lib/d.txt", "delta");
    await harness.writeAsync("src/lib/e.log", "left out");
    const reads = ReadRecordFixture.record(t, harness.folder);

    const checkpoint = await harness.checkpointAsync("Before discard", ["src/lib", "src/b.txt"]);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].sort(), ["checkpoint.json", "files/src/b.txt", "files/src/lib/d.txt", "rules/.gitignore"]);
    assert.deepEqual(reads().filter(u => outside.test(u)), []);
    assert.ok(reads().includes("src/lib/d.txt"));
  });

  it("keeps the ignore files and the repositories' folders outside the paths as the last checkpoint had them, and rules for the whole folder after a whole one", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("other/.gitignore", "*.tmp\n");
    await harness.writeAsync("other/x.txt", "x");
    await harness.writeAsync("vendor/lib/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("vendor/lib/a.txt", "a");
    await harness.writeAsync("src/.gitignore", "*.bak\n");
    await harness.writeAsync("src/b.txt", "beta");
    const whole = await harness.checkpointAsync(null);
    await harness.writeAsync("src/.gitignore", "*.old\n");
    await harness.writeAsync("other/.gitignore", "*.new\n");

    const checkpoint = await harness.checkpointAsync("Before discard", ["src"]);
    const before = await harness.treeAsync(whole);
    const tree = await harness.treeAsync(checkpoint);

    assert.equal(tree.get("rules/other/.gitignore")?.objectId, before.get("rules/other/.gitignore")?.objectId);
    assert.equal((await harness.contentAsync(checkpoint, "rules/src/.gitignore")).toString(), "*.old\n");
    assert.ok(tree.has("rules/.gitignore"));
    const [rules, wholeRules] = [(await harness.recordAsync(checkpoint)).ignoreRules, (await harness.recordAsync(whole)).ignoreRules];
    assert.deepEqual([rules?.ignoresCase, rules?.repositoryFolders, rules?.paths], [wholeRules?.ignoresCase, ["vendor/lib"], null]);
  });

  it("keeps no ignore file or repository folder of the last checkpoint for a folder inside or above the paths that is gone", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    await harness.writeAsync("src/gen/.gitignore", "*.out\n");
    await harness.writeAsync("src/repo/.git/HEAD", "ref: refs/heads/main\n");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("up/.gitignore", "*.out\n");
    await harness.writeAsync("up/c.txt", "gamma");
    await harness.writeAsync("other/.gitignore", "*.tmp\n");
    await harness.checkpointAsync(null);
    for (const folder of ["src/gen", "src/repo", "up"])
      await rm(path.join(harness.folder, folder), { recursive: true });

    const checkpoint = await harness.checkpointAsync("Before discard", ["src", "up/c.txt"]);

    assert.deepEqual([...(await harness.treeAsync(checkpoint)).keys()].filter(u => u.startsWith("rules/")).sort(), ["rules/other/.gitignore"]);
    assert.deepEqual((await harness.recordAsync(checkpoint)).ignoreRules?.repositoryFolders, []);
  });

  it("says its rules hold only for its paths and the folders above them when no earlier checkpoint followed the ignore files, so a compare reads nothing outside them", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("lib/c.txt", "gamma");
    await harness.writeAsync("other/x.log", "log");
    await harness.writeAsync("other/.gitignore", "*.log\n");
    const first = await harness.checkpointAsync("Every file", ["a.txt"]);
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);

    const checkpoint = await harness.checkpointAsync("Before discard", ["src"]);
    const later = await harness.checkpointAsync("Before discard", ["lib"]);
    const whole = await harness.checkpointAsync(null);
    await harness.writeAsync("src/b.txt", "beta 2");
    const untilNow = await harness.compareAsync(checkpoint, null);

    assert.equal((await harness.recordAsync(first)).ignoreRules, null);
    assert.deepEqual([(await harness.recordAsync(checkpoint)).ignoreRules?.paths, (await harness.recordAsync(later)).ignoreRules?.paths,
      (await harness.recordAsync(whole)).ignoreRules?.paths], [["src"], ["src", "lib"], null]);
    assert.deepEqual(untilNow.changes.map(u => `${u.path}|${u.status.value}`), [`src/b.txt|${ChangeStatus.Modified.value}`]);
  });
});

describe("A preview and a restore of a checkpoint limited to paths", () => {
  it("read only its paths and the folders above them, and leave a folder above them that holds other paths", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    await harness.writeAsync("other/x.txt", "x");
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    const checkpoint = await harness.checkpointAsync("Before discard", ["src/b.txt", "new/d.txt"]);
    await rm(path.join(harness.folder, "src", "b.txt"));
    await harness.writeAsync("new/d.txt", "delta");
    await harness.writeAsync("new/e.txt", "epsilon");
    const reads = ReadRecordFixture.record(t, harness.folder);

    const preview = await harness.previewAsync(checkpoint);
    const read = reads();
    const restored = await harness.restoreAsync(await harness.planAsync(checkpoint));

    assert.deepEqual(preview.plan?.steps.filter(u => u.path.endsWith(".txt")).map(u => `${u.path}|${u.action.value}`), ["new/d.txt|Delete", "src/b.txt|Write"]);
    assert.deepEqual(read.filter(u => outside.test(u) || u === "new/e.txt"), []);
    assert.equal(restored.outcome.value, "Restored");
    assert.deepEqual([await harness.fileTextAsync("src/b.txt"), await harness.fileTextAsync("new/d.txt"), await harness.fileTextAsync("new/e.txt")],
      ["beta", null, "epsilon"]);
    await access(path.join(harness.folder, "new"));
  });
});

describe("A compare of a checkpoint limited to paths with the folder", () => {
  for (const earlier of [false, true])
    it(`reports and reads only its paths, as its restore changes only them, ${earlier ? "after a whole capture" : "with no earlier capture"}`, async t => {
      const harness = await CheckpointsHarness.startAsync(t);
      await harness.writeAsync("a.txt", "alpha");
      await harness.writeAsync("other/x.txt", "x");
      await harness.writeAsync("src/b.txt", "beta");
      await harness.writeAsync("src/c.txt", "gamma");
      if (earlier)
        await harness.checkpointAsync(null);
      const checkpoint = await harness.checkpointAsync("Before discard", ["src/b.txt"]);
      await harness.writeAsync("src/b.txt", "beta 2");
      await harness.writeAsync("other/x.txt", "x 2");
      await harness.writeAsync("other/y.txt", "y");
      const reads = ReadRecordFixture.record(t, harness.folder);

      const compared = await harness.compareAsync(checkpoint, null);

      assert.deepEqual(compared.changes.map(u => `${u.path}|${u.status.value}`), [`src/b.txt|${ChangeStatus.Modified.value}`]);
      assert.deepEqual(reads().filter(u => outside.test(u)), []);
    });

  it("reports a deleted, an added and a renamed path under its paths, as its preview does, and nothing a rename takes out of them", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    await harness.writeAsync("src/lib/d.txt", "delta");
    await harness.writeAsync("src/lib/f.txt", "phi");
    const checkpoint = await harness.checkpointAsync("Before discard", ["src/lib", "src/b.txt"]);
    await rm(path.join(harness.folder, "src", "b.txt"));
    await harness.writeAsync("src/lib/new.txt", "new");
    await rename(path.join(harness.folder, "src", "lib", "d.txt"), path.join(harness.folder, "src", "lib", "e.txt"));
    await mkdir(path.join(harness.folder, "other"));
    await rename(path.join(harness.folder, "src", "lib", "f.txt"), path.join(harness.folder, "other", "f.txt"));

    const compared = await harness.compareAsync(checkpoint, null);
    const preview = await harness.previewAsync(checkpoint);

    assert.deepEqual(compared.changes.map(u => `${u.path}|${u.status.value}`), [`src/b.txt|${ChangeStatus.Deleted.value}`, `src/lib/d.txt|${ChangeStatus.Deleted.value}`,
      `src/lib/e.txt|${ChangeStatus.Added.value}`, `src/lib/f.txt|${ChangeStatus.Deleted.value}`, `src/lib/new.txt|${ChangeStatus.Added.value}`]);
    assert.deepEqual(compared.changes.map(u => u.path), [...new Set(preview.plan?.steps.map(u => u.path))].sort());
  });

  it("reports a folder above its paths that became a file, as its restore puts the folder back", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("src/b.txt", "beta");
    await harness.writeAsync("src/c.txt", "gamma");
    const checkpoint = await harness.checkpointAsync("Before discard", ["src/b.txt"]);
    await rm(path.join(harness.folder, "src"), { recursive: true });
    await harness.writeAsync("src", "now a file");

    const compared = await harness.compareAsync(checkpoint, null);
    const preview = await harness.previewAsync(checkpoint);

    assert.deepEqual(compared.changes.map(u => `${u.path}|${u.status.value}`), [`src|${ChangeStatus.KindChanged.value}`, `src/b.txt|${ChangeStatus.Deleted.value}`]);
    assert.deepEqual(compared.changes.map(u => u.path), [...new Set(preview.plan?.steps.map(u => u.path))].sort());
  });
});
