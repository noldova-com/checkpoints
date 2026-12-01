/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";

import "@noldova/context.core";

import { FsmonitorAnswer } from "../../src/models/fsmonitor-answer.ts";
import { FsmonitorClient } from "../../src/services/fsmonitor-client.ts";

// Git's pkt-lines: each a 4-digit hex length that counts itself, and a reply ending with a flush, "0000".
class PktLines {
  public static packet(text: string): string {
    return `${(Buffer.byteLength(text) + 4).toString(16).padStart(4, "0")}${text}`;
  }

  public static reply(...packets: readonly string[]): Buffer {
    return Buffer.from(`${packets.map(u => PktLines.packet(u)).join("")}0000`);
  }
}

// A fake daemon listening on a socket, or on Windows a pipe, that gives each query to answer and keeps what each sent.
class FakeDaemon {
  public readonly endpoint: string;
  public readonly sent: Buffer[] = [];

  private constructor(endpoint: string) {
    this.endpoint = endpoint;
  }

  public static pathIn(folder: string, name: string): string {
    return process.platform === "win32" ? `\\\\.\\pipe\\checkpoints-${randomUUID()}` : path.join(folder, name);
  }

  public static async startAsync(t: TestContext, answer: (socket: Socket) => void): Promise<FakeDaemon> {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fsm-")));
    const daemon = new FakeDaemon(FakeDaemon.pathIn(folder, "d.ipc"));
    const server = createServer(socket => {
      const chunks: Buffer[] = [];
      socket.on("error", () => undefined);
      socket.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        if (Buffer.concat(chunks).toString().endsWith("0000")) {
          daemon.sent.push(Buffer.concat(chunks));
          answer(socket);
        }
      });
    });
    server.listen(daemon.endpoint);
    await once(server, "listening");
    t.after(async () => {
      server.close();
      await rm(folder, { recursive: true, force: true });
    });
    return daemon;
  }
}

describe("FsmonitorClient", { concurrency: true }, () => {
  it("names the daemon's socket in the git dir, and on Windows the pipe Git names after the git dir's path", () => {
    assert.deepEqual([FsmonitorClient.pathOf("/m/stores/a/.git", "darwin"), FsmonitorClient.pathOf("C:\\Users\\p\\stores\\a\\.git", "win32")],
      ["/m/stores/a/.git/fsmonitor--daemon.ipc", "\\\\.\\pipe\\C_\\Users\\p\\stores\\a\\.git\\fsmonitor--daemon.ipc"]);
  });

  it("reads a reply's token and each path, however its content is split in pkt-lines", () => {
    assert.deepEqual(FsmonitorClient.parse(PktLines.reply("t2\0src/\0src/a.txt\0")), new FsmonitorAnswer("t2", ["src/", "src/a.txt"]));
    assert.deepEqual(FsmonitorClient.parse(PktLines.reply("t2\0sr", "c/a.txt\0")), new FsmonitorAnswer("t2", ["src/a.txt"]));
    assert.deepEqual(FsmonitorClient.parse(PktLines.reply("t2\0")), new FsmonitorAnswer("t2", []));
    assert.equal(FsmonitorClient.parse(PktLines.reply("t2\0/\0"))?.isTrivial, true);
    assert.equal(FsmonitorClient.parse(PktLines.reply("t2\0a.txt\0"))?.isTrivial, false);
  });

  it("reads nothing from a reply of another shape", () => {
    const shapes = [
      Buffer.from("zz04"),
      Buffer.from("00030000"),
      Buffer.from("0010t2\0"),
      Buffer.from(PktLines.packet("t2\0")),
      Buffer.concat([PktLines.reply("t2\0"), Buffer.from("0004")]),
      PktLines.reply("t2"),
      PktLines.reply("\0a.txt\0"),
      PktLines.reply("t2\0a.txt"),
      PktLines.reply("t2\0a.txt\0\0")
    ];

    assert.deepEqual(shapes.map(u => FsmonitorClient.parse(u)), shapes.map(() => null));
  });

  it("sends the token and a flush, and reads the reply however it arrives", async t => {
    const { endpoint, sent } = await FakeDaemon.startAsync(t, socket => {
      const whole = PktLines.reply("t2\0a.txt\0");
      socket.write(whole.subarray(0, 7));
      setImmediate(() => socket.end(whole.subarray(7)));
    });

    assert.deepEqual(await FsmonitorClient.queryAsync(endpoint, "t1"), new FsmonitorAnswer("t2", ["a.txt"]));
    assert.deepEqual(sent.map(u => u.toString()), ["0006t10000"]);
  });

  it("gives nothing when the daemon closes without a whole reply, or with one of another shape", async t => {
    const closing = await FakeDaemon.startAsync(t, socket => socket.end(PktLines.packet("t2\0")));
    const malformed = await FakeDaemon.startAsync(t, socket => socket.end("zzzz"));

    assert.deepEqual([await FsmonitorClient.queryAsync(closing.endpoint, "t1"), await FsmonitorClient.queryAsync(malformed.endpoint, "t1")], [null, null]);
  });

  it("gives nothing when no daemon listens, or its reply doesn't come within the limit", async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fsm-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const silent = await FakeDaemon.startAsync(t, () => undefined);

    assert.equal(await FsmonitorClient.queryAsync(FakeDaemon.pathIn(folder, "none.ipc"), "t1"), null);
    assert.equal(await FsmonitorClient.queryAsync(silent.endpoint, "t1", 1), null);
  });
});
