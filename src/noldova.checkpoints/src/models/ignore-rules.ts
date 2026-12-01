/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";
import { RestoreScope } from "../services/restore-scope.ts";
import { IgnoreFile } from "./ignore-file.ts";

export class IgnoreRules {
  private readonly fileMap: Map<string, IgnoreFile> = new Map();
  private readonly repositoryFolderSet: Set<string> = new Set();
  private readonly scope: RestoreScope;
  public readonly ignoresCase: boolean;

  public constructor(ignoresCase: boolean, paths: readonly string[] | null = null) {
    this.ignoresCase = ignoresCase;
    this.scope = new RestoreScope(paths);
  }

  public get files(): readonly IgnoreFile[] {
    return [...this.fileMap.values()];
  }

  public get repositoryFolders(): readonly string[] {
    return [...this.repositoryFolderSet];
  }

  // Whether two sets of rules hold the same ignore files, with the same content, and the same repository folders at or
  // under each of the paths; rules of no mode hold none.
  public static holdSameUnder(first: IgnoreRules | null, second: IgnoreRules | null, paths: readonly string[]): boolean {
    const scope = new RestoreScope(paths);
    const firstKeys = IgnoreRules.keysUnder(first, scope);
    const secondKeys = IgnoreRules.keysUnder(second, scope);
    return firstKeys.length === secondKeys.length && firstKeys.every((t, index) => t === secondKeys[index]);
  }

  public addFile(file: IgnoreFile): void {
    this.fileMap.set(file.folderPath, file);
  }

  public addRepositoryFolder(folderPath: string): void {
    this.repositoryFolderSet.add(folderPath);
  }

  public excludes(path: string, isFolder: boolean): boolean {
    if (!this.scope.reports(path))
      return true;
    for (let end = path.indexOf(Resources.relativePathSeparator); end >= 0; end = path.indexOf(Resources.relativePathSeparator, end + 1))
      if (this.isIgnored(path.slice(0, end), true))
        return true;
    return this.isIgnored(path, isFolder);
  }

  public isIgnored(path: string, isFolder: boolean): boolean {
    const bytes = IgnoreFile.bytesOf(path);
    const name = bytes.slice(bytes.lastIndexOf(Resources.relativePathSeparator) + 1);
    let folder = path;
    do {
      folder = folder.slice(0, Math.max(folder.lastIndexOf(Resources.relativePathSeparator), 0));
      const decision = this.fileMap.get(folder)?.decide(bytes, name, isFolder) ?? null;
      if (!Object.isNull(decision))
        return decision;
    } while (folder !== "" && !this.repositoryFolderSet.has(folder));
    return false;
  }

  private static keysUnder(rules: IgnoreRules | null, scope: RestoreScope): readonly string[] {
    if (Object.isNull(rules))
      return [];
    const files = rules.files.filter(t => scope.includes(t.folderPath)).map(t => `${t.folderPath}${Resources.nulCharacter}${t.content.toString(Resources.hexEncoding)}`);
    return [...files, ...rules.repositoryFolders.filter(t => scope.includes(t))].sort();
  }
}
