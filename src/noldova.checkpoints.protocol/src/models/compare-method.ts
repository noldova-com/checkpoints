/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import "@noldova/context.core";

import { UnknownCompareMethodException } from "../exceptions/unknown-compare-method.exception.ts";

export class CompareMethod {
  public static readonly Watch: CompareMethod = new CompareMethod("Watch");
  public static readonly Walk: CompareMethod = new CompareMethod("Walk");
  private static readonly ALL: readonly CompareMethod[] = [CompareMethod.Watch, CompareMethod.Walk];
  public readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  public static fromJson(value: unknown): CompareMethod {
    const method = CompareMethod.ALL.find(t => t.value === value);
    if (Object.isUndefined(method))
      throw new UnknownCompareMethodException(String(value));
    return method;
  }

  public toJson(): string {
    return this.value;
  }
}
