/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";
import type { JsonObject } from "@noldova/context.json";

import { StoreFileUnreadableException } from "../exceptions/store-file-unreadable.exception.ts";
import { Resources } from "../resources.ts";
import { Failures } from "../services/failures.ts";
import { RelativePath } from "../services/relative-path.ts";
import { RepositoryName } from "../services/repository-name.ts";
import { RestoreScope } from "../services/restore-scope.ts";
import { StoreFile } from "../services/store-file.ts";
import { StoreFormat } from "../services/store-format.ts";
import type { WalkKeeps } from "./walk-keeps.ts";

// What the walk of a whole capture left as it was, kept with the checkpoint it took so a preview whose watch saw no change
// elsewhere since then walks only what changed. It is a cache: a store without it, or with one of another checkpoint, has
// the preview walk the whole folder.
export class KeptPaths implements WalkKeeps {
  private static readonly FIELDS: readonly string[] = [Resources.formatVersionField, Resources.checkpointField, Resources.ignoredPathsField, Resources.repositoryPathsField];

  public readonly checkpoint: string;
  public readonly ignoredPaths: readonly string[];
  public readonly repositoryFolders: ReadonlySet<string>;
  public readonly repositoryPaths: readonly string[];

  public constructor(checkpoint: string, ignoredPaths: readonly string[], repositoryPaths: readonly string[]) {
    this.checkpoint = checkpoint;
    this.ignoredPaths = [...new Set(ignoredPaths)];
    this.repositoryPaths = [...new Set(repositoryPaths)];
    this.repositoryFolders = KeptPaths.foldersOf(this.repositoryPaths);
  }

  public static of(walk: WalkKeeps, checkpoint: string): KeptPaths {
    return new KeptPaths(checkpoint, walk.ignoredPaths, walk.repositoryPaths);
  }

  public static fromJson(value: unknown): KeptPaths {
    const reader = StoreFormat.read(value, Resources.keptPathsModel, KeptPaths.FIELDS);
    StoreFormat.check(reader);
    return new KeptPaths(reader.readString(Resources.checkpointField), reader.readStringArray(Resources.ignoredPathsField), reader.readStringArray(Resources.repositoryPathsField));
  }

  // An unreadable cache, as one a newer module wrote, is no cache.
  public static async readAsync(file: string): Promise<KeptPaths | null> {
    return await Failures.recoverAsync(StoreFile.readAsync(file, t => KeptPaths.fromJson(t)), t => t instanceof StoreFileUnreadableException, null);
  }

  // A walk of only the given paths finds what it keeps there, and in the folders above them; everywhere else what was kept
  // before still is, as nothing changed there.
  public since(walk: WalkKeeps, paths: readonly string[], checkpoint: string): KeptPaths {
    const scope = new RestoreScope(paths);
    const outside = (path: string): boolean => !scope.includes(path);
    return new KeptPaths(checkpoint, [...this.ignoredPaths.filter(outside), ...walk.ignoredPaths], [...this.repositoryPaths.filter(outside), ...walk.repositoryPaths]);
  }

  public toJson(): JsonObject {
    return {
      [Resources.formatVersionField]: Resources.formatVersion,
      [Resources.checkpointField]: this.checkpoint,
      [Resources.ignoredPathsField]: [...this.ignoredPaths],
      [Resources.repositoryPathsField]: [...this.repositoryPaths]
    };
  }

  // A walk marks the folder that holds a repository's own name, and each folder above it, as one that holds a repository;
  // a path kept as the same file as a repository's, under another name, marks none.
  private static foldersOf(repositoryPaths: readonly string[]): ReadonlySet<string> {
    const folders = new Set<string>();
    for (const path of repositoryPaths.filter(t => RepositoryName.matches(t.slice(t.lastIndexOf(Resources.relativePathSeparator) + 1))))
      for (let folder = RelativePath.parentOf(path); folder !== "" && !folders.has(folder); folder = RelativePath.parentOf(folder))
        folders.add(folder);
    return folders;
  }
}
