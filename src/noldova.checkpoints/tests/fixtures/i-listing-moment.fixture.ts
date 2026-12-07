/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

// A change a test makes just before the folder `folder` names is listed, null while the test doesn't know that folder yet.
export interface IListingMoment {
  readonly changeAsync: (folder: string) => Promise<void>;
  readonly folder: () => string | null;
}
