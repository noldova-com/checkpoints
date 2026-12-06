/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

export class RunningPass {
  public readonly controller: AbortController;
  public readonly ended: Promise<void>;

  public constructor(controller: AbortController, ended: Promise<void>) {
    this.controller = controller;
    this.ended = ended;
  }
}
