/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// What a walk of the whole folder leaves as it is: the repositories' own paths, the folders that hold a repository, and
// the paths the ignore files leave out.
export interface WalkKeeps {
  readonly ignoredPaths: readonly string[];
  readonly repositoryFolders: ReadonlySet<string>;
  readonly repositoryPaths: readonly string[];
}
