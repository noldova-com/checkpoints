/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { TreeLineMalformedException } from "../exceptions/tree-line-malformed.exception.ts";
import { Resources } from "../resources.ts";
import { EntryKind } from "./entry-kind.ts";
import { TreeFile } from "./tree-file.ts";

export class TreeListing {
  public readonly files: ReadonlyMap<string, TreeFile>;
  public readonly folders: readonly string[];
  public readonly rules: ReadonlyMap<string, string>;

  public constructor(files: ReadonlyMap<string, TreeFile>, rules: ReadonlyMap<string, string>, folders: readonly string[] = []) {
    this.files = files;
    this.folders = folders;
    this.rules = rules;
  }

  public static join(listings: readonly TreeListing[]): TreeListing {
    return new TreeListing(new Map(listings.flatMap(t => [...t.files])), new Map(listings.flatMap(t => [...t.rules])), listings.flatMap(t => t.folders));
  }

  public static parse(output: string): TreeListing {
    const fields = output.split(Resources.nulCharacter);
    const files = new Map<string, TreeFile>();
    const folders: string[] = [];
    const rules = new Map<string, string>();
    for (let index = 0, line = fields[0], treePath = fields[1]; !Object.isUndefined(line) && !Object.isUndefined(treePath); index += 2, line = fields[index], treePath = fields[index + 1]) {
      const [, mode, , objectId] = line.split(Resources.treeFieldSeparator);
      if (Object.isUndefined(mode) || Object.isUndefined(objectId))
        throw new TreeLineMalformedException(line);
      if (mode === Resources.treeGitMode) {
        if (treePath.startsWith(Resources.filesPrefix))
          folders.push(treePath.slice(Resources.filesPrefix.length));
        continue;
      }
      if (treePath.startsWith(Resources.filesPrefix))
        files.set(treePath.slice(Resources.filesPrefix.length), new TreeFile(EntryKind.ofGitMode(mode), objectId));
      else if (treePath.startsWith(Resources.rulesPrefix))
        rules.set(TreeListing.ruleFolderOf(treePath), objectId);
    }
    return new TreeListing(files, rules, folders);
  }

  public onlyAt(paths: ReadonlySet<string>): TreeListing {
    return new TreeListing(new Map([...this.files].filter(([t]) => paths.has(t))), this.rules, this.folders.filter(t => paths.has(t)));
  }

  private static ruleFolderOf(treePath: string): string {
    const inner = treePath.slice(Resources.rulesPrefix.length);
    return inner.slice(0, Math.max(inner.length - Resources.ignoreFileName.length - 1, 0));
  }
}
