/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { Resources } from "../resources.ts";

export class CheckpointsNames {
  public static readonly service: string = Resources.serviceName;
  public static readonly serviceBrand: unique symbol = Symbol.for(Resources.serviceBrandKey);
}
