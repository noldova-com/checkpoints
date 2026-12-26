/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { Resources } from "../resources.ts";

export class NewestCheckpoint {
  public readonly commit: string;
  public readonly reference: string;

  public constructor(reference: string, commit: string) {
    this.commit = commit;
    this.reference = reference;
  }

  public get id(): string {
    return this.reference.slice(Resources.checkpointReferencePrefix.length);
  }

  public isOf(id: string | null): boolean {
    return !Object.isNull(id) && this.reference === `${Resources.checkpointReferencePrefix}${id}`;
  }
}
