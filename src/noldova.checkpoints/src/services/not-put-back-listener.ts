/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import type { FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";

// One listener of `NotPutBackReport`: the folders it is being told of, and what it took of those still owed.
export class NotPutBackListener {
  public readonly busy: Set<string> = new Set();
  public readonly listener: (event: FilesNotPutBackEvent) => void | Promise<void>;
  public readonly taken: Map<string, FilesNotPutBackEvent> = new Map();

  public constructor(listener: (event: FilesNotPutBackEvent) => void | Promise<void>) {
    this.listener = listener;
  }
}
