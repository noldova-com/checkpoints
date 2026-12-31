/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { writeSync } from "node:fs";
import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

import "@noldova/context.core";

export class ShortWrites {
  public readonly lengths: number[] = [];

  // Every write through a file handle takes only as many of its bytes as `take` says, and reports no error.
  public static async startAsync(t: TestContext, take: (bytes: Buffer) => number): Promise<ShortWrites> {
    const writes = new ShortWrites();
    const prototype = await ShortWrites.prototypeAsync();
    t.mock.method(prototype, "write", async function (this: FileHandle, data: Buffer, offset: number = 0): Promise<{ bytesWritten: number; buffer: Buffer }> {
      const length = take(data.subarray(offset));
      writes.lengths.push(length);
      return await Promise.resolve({ bytesWritten: length === 0 ? 0 : writeSync(this.fd, data, offset, length), buffer: data });
    });
    return writes;
  }

  private static async prototypeAsync(): Promise<Pick<FileHandle, "write">> {
    const folder = await mkdtemp(path.join(tmpdir(), "short-writes-"));
    try {
      const opened = await open(path.join(folder, "probe"), "w");
      const prototype: unknown = opened.constructor.prototype;
      await opened.close();
      assert.ok(ShortWrites.isWriting(prototype));
      return prototype;
    }
    finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  private static isWriting(value: unknown): value is Pick<FileHandle, "write"> {
    return Object.isObject(value) && "write" in value && Object.isFunction(value.write);
  }
}
