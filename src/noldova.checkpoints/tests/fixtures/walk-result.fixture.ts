/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */
import { WalkResult } from "../../src/models/walk-result.ts";

export class WalkResultFixture {
  // A walk that kept the given ignored paths and repositories, marking the folder above each repository's own name as one
  // that holds a repository.
  public static of(ignored: readonly string[], repositories: readonly string[]): WalkResult {
    const walk = new WalkResult(null);
    for (const path of ignored)
      walk.addIgnoredPath(path);
    for (const path of repositories) {
      walk.addRepositoryPath(path);
      if (path.toLowerCase().endsWith(".git"))
        walk.addRepositoryFolder(path.slice(0, Math.max(0, path.lastIndexOf("/"))));
    }

    return walk;
  }
}
