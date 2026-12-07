/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { JsonException } from "@noldova/context.json";

import { UnsupportedStoreFormatException } from "../../src/api/index.ts";
import { KeptPaths } from "../../src/models/kept-paths.ts";
import { WalkResult } from "../../src/models/walk-result.ts";

describe("KeptPaths", { concurrency: true }, () => {
  const walkOf = (ignored: readonly string[], repositories: readonly string[]): WalkResult => {
    const walk = new WalkResult(null);
    for (const path of ignored)
      walk.addIgnoredPath(path);
    for (const path of repositories) {
      walk.addRepositoryPath(path);
      if (path.toLowerCase().endsWith(".git"))
        walk.addRepositoryFolder(path.slice(0, Math.max(0, path.lastIndexOf("/"))));
    }
    return walk;
  };

  it("marks the folder that holds a repository's own name and each folder above it, as a walk does, and none for a path kept under another name", () => {
    const walk = walkOf([], [".git", "tool/.git", "vendor/lib/.git", "vendor/lib/x/.GIT", "alias"]);

    const kept = KeptPaths.of(walk, "c1");

    assert.deepEqual([...kept.repositoryFolders].sort(), ["tool", "vendor", "vendor/lib", "vendor/lib/x"]);
    assert.deepEqual([...kept.repositoryFolders].sort(), [...walk.repositoryFolders].sort());
    assert.equal(kept.checkpoint, "c1");
  });

  it("keeps, after a walk of some paths, what that walk kept and, only outside those paths, what was kept before", () => {
    const before = new KeptPaths("c1", ["build", "src/out", "logs"], ["a/.git", "src/lib/.git"]);

    const after = before.since(walkOf(["src/gen", "logs"], ["b/.git"]), ["src", "b"], "c2");

    assert.equal(after.checkpoint, "c2");
    assert.deepEqual(after.ignoredPaths, ["build", "logs", "src/gen"]);
    assert.deepEqual(after.repositoryPaths, ["a/.git", "b/.git"]);
    assert.deepEqual([...after.repositoryFolders].sort(), ["a", "b"]);
  });

  it("writes and reads itself, refuses another format or an unknown field, and reads a file it can't as no kept paths", async t => {
    const folder = await mkdtemp(path.join(tmpdir(), "kept-"));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const kept = new KeptPaths("c1", ["build"], ["tool/.git"]);
    const file = path.join(folder, "kept.json");
    const newer = { ...kept.toJson(), formatVersion: 2 };

    assert.deepEqual(KeptPaths.fromJson(JSON.parse(JSON.stringify(kept.toJson()))), kept);
    assert.throws(() => KeptPaths.fromJson(newer), UnsupportedStoreFormatException);
    assert.throws(() => KeptPaths.fromJson({ ...kept.toJson(), extra: 1 }), JsonException);
    assert.equal(await KeptPaths.readAsync(file), null);
    await writeFile(file, JSON.stringify(newer));
    assert.equal(await KeptPaths.readAsync(file), null);
    await writeFile(file, "{");
    assert.equal(await KeptPaths.readAsync(file), null);
    await writeFile(file, JSON.stringify(kept.toJson()));
    assert.deepEqual(await KeptPaths.readAsync(file), kept);
  });
});
