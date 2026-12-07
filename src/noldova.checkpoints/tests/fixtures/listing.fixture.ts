/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { promises } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import type { TestContext } from "node:test";

import type { IListingMoment } from "./i-listing-moment.fixture.ts";

export class ListingFixture {
  // Each folder a walk lists while the test runs, as relative paths of the given folder, "" for the folder itself. The
  // listing is mocked for the whole process, so a test that records it runs with no other test beside it.
  public static recordListings(t: TestContext, folder: string): readonly string[] {
    const listed: string[] = [];
    const readdir = promises.readdir;
    const listing = t.mock.method(promises, "readdir", async (...args: Parameters<typeof readdir>) => {
      listed.push(path.relative(folder, path.resolve(String(args[0]))).split(path.sep).join("/"));

      return await readdir(...args);
    });
    syncBuiltinESMExports();
    t.after(() => {
      listing.mock.restore();
      syncBuiltinESMExports();
    });

    return listed;
  }

  public static beforeListing(t: TestContext, ...moments: readonly IListingMoment[]): void {
    const readdir = promises.readdir;
    const pending = [...moments];
    const listing = t.mock.method(promises, "readdir", async (...args: Parameters<typeof readdir>) => {
      const folder = path.resolve(String(args[0]));
      for (const moment of pending.filter(u => u.folder() === folder)) {
        pending.splice(pending.indexOf(moment), 1);
        await moment.changeAsync(folder);
      }

      return await readdir(...args);
    });
    syncBuiltinESMExports();
    t.after(() => {
      listing.mock.restore();
      syncBuiltinESMExports();
      assert.equal(pending.length, 0, "a listing the test changes never came");
    });
  }
}
