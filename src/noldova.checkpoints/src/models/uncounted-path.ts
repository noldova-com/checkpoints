/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { RestoreScope } from "../services/restore-scope.ts";

export class UncountedPath {
  public readonly location: string;
  public readonly path: string;
  public readonly repositories: ReadonlySet<string>;
  public readonly scope: RestoreScope | null;

  public constructor(location: string, path: string, repositories: ReadonlySet<string>, scope: RestoreScope | null) {
    this.location = location;
    this.path = path;
    this.repositories = repositories;
    this.scope = scope;
  }
}
