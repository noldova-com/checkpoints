/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { RestoreScope } from "../../src/services/restore-scope.ts";

describe("RestoreScope's lookups", { concurrency: true }, () => {
  it("answers for a path without going through the listed paths, however many a watch gives", () => {
    let reads = 0;
    const listed = [...Array.from({ length: 20_000 }, (_, i) => `src/f${i}.txt`), "lib/deep/x.txt"];
    const counted = new Proxy(listed, {
      get: (target, key, receiver): unknown => {
        if (typeof key === "string" && /^\d+$/.test(key))
          reads++;
        return Reflect.get(target, key, receiver);
      }
    });
    const scope = new RestoreScope(counted);
    const built = reads;

    const answers = [scope.includes("src/f19999.txt"), scope.includes("src/f19999.txt/inner"), scope.includes("src/f20000.txt"), scope.includes("lib/deep"),
      scope.reports("lib/deep"), scope.reports("lib"), scope.reports("src"), scope.reports("other")];

    assert.deepEqual([answers, reads - built], [[true, true, false, false, true, true, true, false], 0]);
  });

  it("takes a listed folder's name only up to a separator, so a sibling whose name starts with it is outside", () => {
    const scope = new RestoreScope(["src", "a/b"]);

    assert.deepEqual([scope.includes("src2/a.txt"), scope.includes("src/a.txt"), scope.reports("a"), scope.reports("a/b2"), scope.includes("a")],
      [false, true, true, false, false]);
  });

  it("holds and reports every path when it lists none", () => {
    const scope = new RestoreScope(null);

    assert.deepEqual([scope.includes("any/path"), scope.reports("any")], [true, true]);
  });
});
