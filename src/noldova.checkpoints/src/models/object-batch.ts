/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { StoreAnswersMismatchException } from "../exceptions/store-answers-mismatch.exception.ts";
import { StoredObject } from "./stored-object.ts";

export class ObjectBatch {
  private readonly byName: ReadonlyMap<string, StoredObject>;

  public constructor(names: readonly string[], objects: readonly StoredObject[]) {
    if (names.length !== objects.length)
      throw new StoreAnswersMismatchException(names.length, objects.length);
    const byName = new Map<string, StoredObject>();
    names.forEach((name, index) => byName.set(name, objects[index] ?? StoredObject.Missing));
    this.byName = byName;
  }

  public get(name: string): StoredObject {
    return this.byName.get(name) ?? StoredObject.Missing;
  }
}
