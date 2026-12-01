/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { type PathLike, promises } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import type { TestContext } from "node:test";

export class ReadRecordFixture {
  public static record(t: TestContext, folder: string): () => readonly string[] {
    const read = new Set<string>();
    const note = (location: PathLike | promises.FileHandle): void => {
      const resolved = path.resolve(String(location));
      if (resolved.startsWith(`${folder}${path.sep}`))
        read.add(path.relative(folder, resolved).split(path.sep).join("/"));
    };
    const { lstat, open, readdir, stat } = promises;
    const mocks = [
      t.mock.method(promises, "lstat", async (...args: Parameters<typeof lstat>) => {
        note(args[0]);
        return await lstat(...args);
      }),
      t.mock.method(promises, "open", async (...args: Parameters<typeof open>) => {
        note(args[0]);
        return await open(...args);
      }),
      t.mock.method(promises, "readdir", async (...args: Parameters<typeof readdir>) => {
        note(args[0]);
        return await readdir(...args);
      }),
      t.mock.method(promises, "stat", async (...args: Parameters<typeof stat>) => {
        note(args[0]);
        return await stat(...args);
      })
    ];
    syncBuiltinESMExports();
    t.after(() => {
      for (const mock of mocks)
        mock.mock.restore();
      syncBuiltinESMExports();
    });
    return () => [...read].sort();
  }
}
