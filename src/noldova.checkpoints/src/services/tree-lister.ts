/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { ChangedPaths } from "../models/changed-paths.ts";
import type { FolderStore } from "../models/folder-store.ts";
import { TreeListing } from "../models/tree-listing.ts";
import { Resources } from "../resources.ts";
import { GitPath } from "./git-path.ts";
import type { GitRunner } from "./git-runner.ts";
import { RelativePath } from "./relative-path.ts";

export class TreeLister {
  private readonly git: GitRunner;

  public constructor(git: GitRunner) {
    this.git = git;
  }

  // For given paths, `ls-tree` gives the folders above them. Asked for a folder and one inside it, it gives what is directly
  // in the outer one, and the outer one itself only with `-t`. The rest of what is in there isn't listed, as only this side
  // would have it and it would look changed.
  public async listAsync(store: FolderStore, commit: string, signal: AbortSignal, paths: readonly string[] | null = null): Promise<TreeListing> {
    if (Object.isNull(paths)) {
      const output = await this.git.runAsync(store, Resources.diffTreeCommand, [...Resources.diffTreeArguments, Resources.emptyTreeId, commit], "", signal);
      return TreeListing.parse(output.toString(Resources.utf8Encoding));
    }
    const above = new Set(paths.flatMap(t => TreeLister.foldersAbove(t)));
    const listings: TreeListing[] = [];
    for (const pathspecs of TreeLister.batchesOf([Resources.rulesFolder, ...paths.map(t => GitPath.ofEntry(t))]))
      listings.push(await this.listPathsAsync(store, Resources.diffTreeCommand, [...Resources.diffTreeArguments, Resources.emptyTreeId, commit], pathspecs, signal));
    for (const pathspecs of TreeLister.batchesOf([...above].map(t => GitPath.ofEntry(t))))
      listings.push((await this.listPathsAsync(store, Resources.lsTreeCommand, [...Resources.lsTreeArguments, commit], pathspecs, signal)).onlyAt(above));
    return TreeListing.join(listings);
  }

  public async listChangedAsync(store: FolderStore, from: string, to: string, signal: AbortSignal): Promise<readonly string[]> {
    const output = await this.git.runAsync(store, Resources.diffTreeCommand, [...Resources.diffTreeNamesArguments, from, to], "", signal);
    return ChangedPaths.parse(output.toString(Resources.utf8Encoding));
  }

  public async listRulesAsync(store: FolderStore, commit: string, signal: AbortSignal): Promise<ReadonlyMap<string, string>> {
    const output = await this.git.runAsync(store, Resources.diffTreeCommand,
      [...Resources.diffTreeArguments, Resources.emptyTreeId, commit, Resources.pathspecSeparator, Resources.rulesFolder], "", signal);
    return TreeListing.parse(output.toString(Resources.utf8Encoding)).rules;
  }

  private async listPathsAsync(store: FolderStore, command: string, args: readonly string[], pathspecs: readonly string[], signal: AbortSignal): Promise<TreeListing> {
    const output = await this.git.runAsync(store, command, [...args, Resources.pathspecSeparator, ...pathspecs.map(t => `${Resources.literalPathspecPrefix}${t}`)], "", signal);
    return TreeListing.parse(output.toString(Resources.utf8Encoding));
  }

  private static batchesOf(pathspecs: readonly string[]): readonly (readonly string[])[] {
    const batches: string[][] = [];
    let length = Number.POSITIVE_INFINITY;
    for (const pathspec of pathspecs) {
      const added = Resources.literalPathspecPrefix.length + pathspec.length + 1;
      const batch = batches.at(-1);
      if (Object.isUndefined(batch) || length + added > Resources.pathspecsLength) {
        batches.push([pathspec]);
        length = added;
      }
      else {
        batch.push(pathspec);
        length += added;
      }
    }
    return batches;
  }

  private static foldersAbove(relativePath: string): readonly string[] {
    const folders: string[] = [];
    for (let folder = RelativePath.parentOf(relativePath); folder !== ""; folder = RelativePath.parentOf(folder))
      folders.push(folder);
    return folders;
  }
}
