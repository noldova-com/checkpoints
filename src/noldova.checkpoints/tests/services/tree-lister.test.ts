/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, rm, symlink } from "node:fs/promises";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";

import { UnknownGitModeException } from "../../src/api/index.ts";
import { EntryKind } from "../../src/models/entry-kind.ts";
import { FolderStore } from "../../src/models/folder-store.ts";
import { GitLimits } from "../../src/models/git-limits.ts";
import { TreeFile } from "../../src/models/tree-file.ts";
import { GitBuildLocator } from "../../src/services/git-build.locator.ts";
import { GitRunner } from "../../src/services/git-runner.ts";
import { RestoreScope } from "../../src/services/restore-scope.ts";
import { TreeLister } from "../../src/services/tree-lister.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";
import { HarnessedService } from "../fixtures/harnessed-service.fixture.ts";

describe("TreeLister", { concurrency: true }, () => {
  const uncancelled: AbortSignal = new AbortController().signal;

  const startAsync = async (t: TestContext): Promise<HarnessedService<TreeLister>> => {
    const harness = await CheckpointsHarness.startAsync(t);
    const git = new GitRunner(harness.context, await new GitBuildLocator(import.meta.dirname).locateAsync(process.platform, process.arch), new GitLimits(60_000, 60_000, 600_000, 10_000),
      harness.clock);
    return new HarnessedService(new TreeLister(git), new FolderStore(harness.context.moduleFolder, CheckpointsHarness.identity), harness);
  };

  it("lists a checkpoint's files and links by their paths in the folder, and its .gitignore files by their folders, in one diff-tree", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("sub/.gitignore", "*.tmp\n");
    await harness.writeAsync("a.txt", "a");
    await mkdir(path.join(harness.folder, "real"));
    await symlink(path.join(harness.folder, "real"), path.join(harness.folder, "out"), "junction");
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const checkpoint = await harness.checkpointAsync(null);
    const tree = await harness.treeAsync(checkpoint);
    const idOf = (treePath: string): string => {
      const entry = tree.get(treePath);
      assert.ok(!Object.isUndefined(entry));
      return entry.objectId;
    };
    const start = harness.context.requests.length;

    const listing = await lister.listAsync(store, `refs/checkpoints/${checkpoint.id}`, uncancelled);

    assert.deepEqual(listing.files, new Map([
      [".gitignore", new TreeFile(EntryKind.File, idOf("files/.gitignore"))],
      ["a.txt", new TreeFile(EntryKind.File, idOf("files/a.txt"))],
      ["out", new TreeFile(EntryKind.Link, idOf("files/out"))],
      ["sub/.gitignore", new TreeFile(EntryKind.File, idOf("files/sub/.gitignore"))]
    ]));
    assert.deepEqual(listing.rules, new Map([["", idOf("rules/.gitignore")], ["sub", idOf("rules/sub/.gitignore")]]));
    assert.deepEqual(harness.commandsSince(start), ["diff-tree"]);
  });

  it("lists for given paths only the files and links under them, each one at a folder above them, and every rule, taking each path as it is written", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("sub/.gitignore", "*.tmp\n");
    await harness.writeAsync("a.txt", "a");
    await harness.writeAsync("[ab].txt", "glob");
    await harness.writeAsync("keep/b.txt", "b");
    await harness.writeAsync("keep/deep/c.txt", "c");
    await harness.writeAsync("keep/deep/more/d.txt", "d");
    await harness.writeAsync("other/e.txt", "e");
    await harness.writeAsync("up", "a file where a listed path's folder would be");
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const checkpoint = await harness.checkpointAsync(null);
    const reference = `refs/checkpoints/${checkpoint.id}`;
    const whole = await lister.listAsync(store, reference, uncancelled);
    const paths = ["[ab].txt", "keep/deep", "up/inner.txt", "gone/f.txt"];
    const scope = new RestoreScope(paths);
    const start = harness.context.requests.length;

    const listing = await lister.listAsync(store, reference, uncancelled, paths);

    assert.deepEqual(listing.files, new Map([...whole.files].filter(([u]) => scope.reports(u))));
    assert.deepEqual([...listing.files.keys()].sort(), ["[ab].txt", "keep/deep/c.txt", "keep/deep/more/d.txt", "up"]);
    assert.deepEqual(listing.rules, whole.rules);
    assert.deepEqual(listing.folders, ["keep"]);
    assert.deepEqual(harness.context.requests.slice(start).map(u => u.arguments.join(" ")), [
      `diff-tree -r -z --no-renames 4b825dc642cb6eb9a060e54bf8d69288fbee4904 ${reference} -- :(literal)rules :(literal)files/[ab].txt :(literal)files/keep/deep ` +
        ":(literal)files/up/inner.txt :(literal)files/gone/f.txt",
      `ls-tree -t -z --format=:0 %(objectmode) 0 %(objectname) A%x00%(path) ${reference} -- :(literal)files/keep :(literal)files/up :(literal)files/gone`
    ]);
  });

  it("lists nothing else in the folders above given paths when one of those folders is inside another", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync("outer/beside.txt", "beside");
    await harness.writeAsync("outer/other/o.txt", "o");
    await harness.writeAsync("outer/inner/beside.txt", "beside");
    await harness.writeAsync("outer/inner/deep/a.txt", "a");
    await harness.writeAsync("outer/inner/deep/beside.txt", "beside");
    await harness.writeAsync("outer/inner/up", "a file where a listed path's folder would be");
    const reference = `refs/checkpoints/${(await harness.checkpointAsync(null)).id}`;

    const listing = await lister.listAsync(store, reference, uncancelled, ["outer/inner/deep/a.txt", "outer/inner/up/gone.txt"]);

    assert.deepEqual([...listing.files.keys()].sort(), ["outer/inner/deep/a.txt", "outer/inner/up"]);
    assert.deepEqual([...listing.folders].sort(), ["outer", "outer/inner", "outer/inner/deep"]);
  });

  it("lists each folder above a given path that the checkpoint holds, also when it doesn't hold the folder inside it", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync("outer/inner/beside.txt", "beside");
    const reference = `refs/checkpoints/${(await harness.checkpointAsync(null)).id}`;

    const listing = await lister.listAsync(store, reference, uncancelled, ["outer/inner/new/a.txt"]);

    assert.deepEqual([[...listing.files.keys()], [...listing.folders].sort()], [[], ["outer", "outer/inner"]]);
  });

  it("lists many given paths in as many commands as keep each one's paths under 16,000 characters, giving what one command would", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync("z.txt", "z");
    const checkpoint = await harness.checkpointAsync(null);
    const reference = `refs/checkpoints/${checkpoint.id}`;
    const paths = [...Array.from({ length: 300 }, (_, u) => `missing-${String(u).padStart(3, "0")}-${"n".repeat(48)}.txt`), "z.txt"];
    const start = harness.context.requests.length;

    const listing = await lister.listAsync(store, reference, uncancelled, paths);

    const commands = harness.context.requests.slice(start).map(u => u.arguments);
    assert.deepEqual([...listing.files.keys()], ["z.txt"]);
    assert.deepEqual(commands.map(u => u[0]), ["diff-tree", "diff-tree"]);
    assert.ok(commands.every(u => u.slice(u.indexOf("--") + 1).join(" ").length <= 16_000));
    assert.deepEqual(commands.flatMap(u => u.slice(u.indexOf("--") + 1)), [":(literal)rules", ...paths.map(u => `:(literal)files/${u}`)]);
  });

  it("lists the paths whose files differ between two checkpoints in one diff-tree, a .gitignore among them", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    await harness.writeAsync(".gitignore", "*.log\n");
    await harness.writeAsync("a.txt", "a");
    await harness.writeAsync("same.txt", "same");
    await harness.writeAsync("gone.txt", "gone");
    harness.context.settings.write("checkpoints.followIgnoreFiles", true);
    const first = await harness.checkpointAsync(null);
    await harness.writeAsync("a.txt", "a 2");
    await harness.writeAsync("sub/new.txt", "new");
    await rm(path.join(harness.folder, "gone.txt"));
    const second = await harness.checkpointAsync(null);
    await harness.writeAsync(".gitignore", "*.tmp\n");
    const third = await harness.checkpointAsync(null);
    const start = harness.context.requests.length;

    const changed = await lister.listChangedAsync(store, `refs/checkpoints/${first.id}`, `refs/checkpoints/${second.id}`, uncancelled);
    const commands = harness.context.requests.length - start;
    const rules = await lister.listChangedAsync(store, `refs/checkpoints/${second.id}`, `refs/checkpoints/${third.id}`, uncancelled);

    assert.deepEqual([changed, commands, rules], [["a.txt", "gone.txt", "sub/new.txt"], 1, [".gitignore"]]);
  });

  it("refuses a tree with a mode the module never writes, such as a submodule's", async t => {
    const { service: lister, store, harness } = await startAsync(t);
    const checkpoint = await harness.checkpointAsync(null);
    const commit = (await harness.gitAsync(["rev-parse", `refs/checkpoints/${checkpoint.id}`])).toString("utf8").trim();
    const files = (await harness.gitAsync(["mktree"], `160000 commit ${commit}\tsub\n`)).toString("utf8").trim();
    const root = (await harness.gitAsync(["mktree"], `040000 tree ${files}\tfiles\n`)).toString("utf8").trim();
    const planted = (await harness.gitAsync(["-c", "user.name=Test", "-c", "user.email=user-1@host-1.example", "commit-tree", root, "-m", "planted"])).toString("utf8").trim();

    await assert.rejects(lister.listAsync(store, planted, uncancelled),
      new UnknownGitModeException("160000"));
  });
});
