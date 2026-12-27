/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { promises } from "node:fs";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

import { FailureFixture } from "./failure.fixture.ts";

export class CaseFixture {
  // Has any system find an item by a name that differs only by letter case, as macOS and Windows do: the last part of a path
  // that names nothing stands for the item beside it of the same upper-case name. The lookups are mocked for the whole
  // process, so a test that uses this runs with no other test beside it.
  public static ignoreCase(t: TestContext): void {
    const { lstat, readdir } = promises;
    const foundAsync = async (location: string): Promise<string> => {
      const names = await readdir(path.dirname(location)).catch((error: unknown): string[] => {
        if (!FailureFixture.hasCode(error, "ENOENT"))
          throw error;
        return [];
      });
      const name = path.basename(location);
      return names.includes(name) ? location : path.join(path.dirname(location), names.find(u => u.toUpperCase() === name.toUpperCase()) ?? name);
    };
    const looking = t.mock.method(promises, "lstat", async (...args: Parameters<typeof lstat>) => await lstat(await foundAsync(String(args[0])), args[1]));
    const listing = t.mock.method(promises, "readdir", async (...args: Parameters<typeof readdir>) => await readdir(await foundAsync(String(args[0])), args[1]));
    syncBuiltinESMExports();
    t.after(() => {
      looking.mock.restore();
      listing.mock.restore();
      syncBuiltinESMExports();
    });
  }

  // Has any system find an item only by its exact name, as Linux does, by the same mock and with the same care.
  public static tellCase(t: TestContext): void {
    const { lstat, readdir } = promises;
    const looking = t.mock.method(promises, "lstat", async (...args: Parameters<typeof lstat>) => {
      const location = String(args[0]);
      if (!(await readdir(path.dirname(location))).includes(path.basename(location)))
        throw new FailureFixture(`ENOENT: no such file or directory, lstat '${location}'`, "ENOENT");
      return await lstat(...args);
    });
    syncBuiltinESMExports();
    t.after(() => {
      looking.mock.restore();
      syncBuiltinESMExports();
    });
  }

  public static async ignoresCaseAsync(): Promise<boolean> {
    const folder = await mkdtemp(path.join(tmpdir(), "case-"));
    try {
      await writeFile(path.join(folder, "probe.txt"), "");
      return await access(path.join(folder, "PROBE.TXT")).then(() => true, (error: unknown) => {
        if (!FailureFixture.hasCode(error, "ENOENT"))
          throw error;
        return false;
      });
    }
    finally {
      await rm(folder, { recursive: true, force: true });
    }
  }
}
