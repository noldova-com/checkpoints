/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { existsSync } from "node:fs";
import { symlink } from "node:fs/promises";
import path from "node:path";

import type { CheckpointsHarness } from "./checkpoints-harness.fixture.ts";

// One of the names that lead to a harness's folder.
export class NamedFolder {
  public static readonly all: readonly NamedFolder[] = [
    new NamedFolder("the same path", async harness => await Promise.resolve(harness.folder)),
    new NamedFolder("a path in another letter case", async ({ folder }) => {
      const cased = path.join(path.dirname(folder), path.basename(folder).toUpperCase());
      return await Promise.resolve(existsSync(cased) ? cased : folder);
    }),
    new NamedFolder("a path through a link", async harness => {
      const link = path.join(harness.root, "linked");
      await symlink(path.dirname(harness.folder), link, process.platform === "win32" ? "junction" : "dir");
      return path.join(link, path.basename(harness.folder));
    })
  ];

  public readonly name: string;
  public readonly nameAsync: (harness: CheckpointsHarness) => Promise<string>;

  private constructor(name: string, nameAsync: (harness: CheckpointsHarness) => Promise<string>) {
    this.name = name;
    this.nameAsync = nameAsync;
  }
}
