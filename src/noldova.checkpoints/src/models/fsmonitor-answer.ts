/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

// The fsmonitor daemon's answer to a query: the token to ask with next, and each path changed since the token asked with,
// relative to the folder with `/` between names; "/" among them says anything may have changed.
export class FsmonitorAnswer {
  public readonly paths: readonly string[];
  public readonly token: string;

  public constructor(token: string, paths: readonly string[]) {
    this.paths = paths;
    this.token = token;
  }

  public get isTrivial(): boolean {
    return this.paths.includes(Resources.trivialPath);
  }
}
