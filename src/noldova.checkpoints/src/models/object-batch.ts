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
    const answers = objects[Symbol.iterator]();
    const byName = new Map<string, StoredObject>();
    for (const name of names) {
      const answer = answers.next();
      if (answer.done === true)
        throw new StoreAnswersMismatchException(names.length, objects.length);
      byName.set(name, answer.value);
    }
    if (answers.next().done !== true)
      throw new StoreAnswersMismatchException(names.length, objects.length);
    this.byName = byName;
  }

  public get(name: string): StoredObject {
    return this.byName.get(name) ?? StoredObject.Missing;
  }
}
