/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { execFile } from "node:child_process";
import { chmod } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

export class AccessFixture {
  public static readonly isRoot: boolean = process.getuid?.() === 0;
  private static readonly runAsync: (file: string, args: readonly string[]) => Promise<unknown> = promisify(execFile);

  public static async whileDeniedAsync(location: string, action: () => Promise<void>): Promise<void> {
    await AccessFixture.denyReadingAsync(location);
    try {
      await action();
    }
    finally {
      await AccessFixture.allowReadingAsync(location);
    }
  }

  public static async whileHiddenAsync(target: string, action: () => Promise<void>): Promise<void> {
    const isWindows = process.platform === "win32";
    const location = isWindows ? target : path.dirname(target);
    await (isWindows ? AccessFixture.runAsync("icacls", [location, "/deny", "*S-1-1-0:(RX)"]) : chmod(location, 0o000));
    try {
      await action();
    }
    finally {
      await (isWindows ? AccessFixture.runAsync("icacls", [location, "/remove:d", "*S-1-1-0"]) : chmod(location, 0o755));
    }
  }

  public static async denyReadingAsync(location: string): Promise<void> {
    await (process.platform === "win32" ? AccessFixture.runAsync("icacls", [location, "/deny", "*S-1-1-0:(RD)"]) : chmod(location, 0o000));
  }

  public static async allowReadingAsync(location: string): Promise<void> {
    await (process.platform === "win32" ? AccessFixture.runAsync("icacls", [location, "/remove:d", "*S-1-1-0"]) : chmod(location, 0o755));
  }

  // Keeps a folder from being removed or renamed; Windows also takes the right to from the folder above it.
  public static async denyRemovingAsync(location: string): Promise<void> {
    if (process.platform !== "win32")
      return await chmod(location, 0o555);
    await AccessFixture.runAsync("icacls", [path.dirname(location), "/deny", "*S-1-1-0:(DC)"]);
    await AccessFixture.runAsync("icacls", [location, "/deny", "*S-1-1-0:(OI)(CI)(DE,DC)"]);
  }

  public static async allowRemovingAsync(location: string): Promise<void> {
    if (process.platform !== "win32")
      return await chmod(location, 0o755);
    await AccessFixture.runAsync("icacls", [location, "/remove:d", "*S-1-1-0"]);
    await AccessFixture.runAsync("icacls", [path.dirname(location), "/remove:d", "*S-1-1-0"]);
  }

  public static async denyAddingAsync(location: string): Promise<void> {
    await (process.platform === "win32" ? AccessFixture.runAsync("icacls", [location, "/deny", "*S-1-1-0:(WD,AD)"]) : chmod(location, 0o555));
  }

  public static async allowAddingAsync(location: string): Promise<void> {
    await (process.platform === "win32" ? AccessFixture.runAsync("icacls", [location, "/remove:d", "*S-1-1-0"]) : chmod(location, 0o755));
  }

  public static async whileReadOnlyAsync(location: string, action: () => Promise<void>): Promise<void> {
    await AccessFixture.denyAddingAsync(location);
    try {
      await action();
    }
    finally {
      await AccessFixture.allowAddingAsync(location);
    }
  }
}
