/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";
import { CaptureMode } from "@noldova/checkpoints.protocol";

import type { WalkResult } from "../../src/models/walk-result.ts";
import { FolderWalker } from "../../src/services/folder-walker.ts";
import { RestoreScope } from "../../src/services/restore-scope.ts";

const folderAsync = async (t: TestContext, files: Readonly<Record<string, string>>): Promise<string> => {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), "walker-paths-")));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const [relativePath, content] of Object.entries(files)) {
    const location = path.join(folder, ...relativePath.split("/"));
    await mkdir(path.dirname(location), { recursive: true });
    await writeFile(location, content);
  }
  return folder;
};

const walkAsync = async (folder: string, paths: readonly string[] | null): Promise<WalkResult> =>
  await new FolderWalker(process.platform).walkAsync(folder, CaptureMode.IgnoreFiles, new AbortController().signal, paths) ?? assert.fail("The folder wasn't walked.");

const seenOf = (walk: WalkResult, scope: RestoreScope): readonly unknown[] => [
  walk.entries.map(u => u.path).filter(u => scope.includes(u)),
  walk.ignoredPaths.filter(u => scope.reports(u)),
  walk.repositoryPaths.filter(u => scope.reports(u)),
  [...walk.repositoryFolders].filter(u => scope.reports(u)).sort(),
  walk.rules?.files.map(u => u.folderPath).filter(u => u === "" || scope.reports(u)).sort()
];

describe("FolderWalker, limited to paths", () => {
  it("leaves a path out under a folder above it that the ignore files ignore, as the whole walk does", async t => {
    const folder = await folderAsync(t, { ".gitignore": "build/\n", "build/out.txt": "out", "src/a.txt": "a" });
    const paths = ["build/out.txt"];

    const limited = await walkAsync(folder, paths);
    const whole = await walkAsync(folder, null);

    assert.deepEqual(seenOf(limited, new RestoreScope(paths)), seenOf(whole, new RestoreScope(paths)));
    assert.deepEqual([limited.entries.length, limited.ignoredPaths], [0, ["build"]]);
  });

  it("keeps a path under a folder above it that holds a repository, as the whole walk does, and marks each folder whose other paths it didn't walk", async t => {
    const folder = await folderAsync(t, {
      "vendor/lib/.git/HEAD": "ref: refs/heads/main\n", "vendor/lib/.gitignore": "*.tmp\n", "vendor/lib/a.txt": "a", "vendor/lib/b.txt": "b", "c.txt": "c"
    });
    const paths = ["vendor/lib/a.txt"];

    const limited = await walkAsync(folder, paths);
    const whole = await walkAsync(folder, null);

    assert.deepEqual(seenOf(limited, new RestoreScope(paths)), seenOf(whole, new RestoreScope(paths)));
    assert.deepEqual([limited.entries.map(u => u.path), limited.repositoryPaths, [...limited.partialFolders].sort()],
      [["vendor/lib/a.txt"], ["vendor/lib/.git"], ["", "vendor/lib"]]);
    assert.deepEqual([...whole.partialFolders], []);
  });

  it("keeps a file a path goes through, as the whole walk does, so a restore can put the folder back", async t => {
    const folder = await folderAsync(t, { "a.txt": "a", "b.txt": "b" });

    const limited = await walkAsync(folder, ["a.txt/inner"]);

    assert.deepEqual([limited.entries.map(u => u.path), [...limited.partialFolders], limited.emptyFolders], [["a.txt"], [""], []]);
  });
});
