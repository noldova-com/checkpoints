/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { connect } from "node:net";
import path from "node:path";

import "@noldova/context.core";

import { FsmonitorAnswer } from "../models/fsmonitor-answer.ts";
import { Resources } from "../resources.ts";

// Asks Git's fsmonitor daemon what changed since a token, as Git's own fsmonitor-ipc.c does: the token in pkt-lines and
// a flush, answered with pkt-lines up to a flush holding the next token, a NUL, and each path with a NUL after it. Git
// doesn't document this as a stable interface, so any reply of another shape, a refused connection or a reply that
// doesn't come in time gives null, and the caller walks.
export class FsmonitorClient {
  // The daemon's endpoint: a Unix socket in the git dir, or on Windows the pipe Git names after the git dir's real path.
  public static pathOf(gitFolder: string, platform: string): string {
    if (platform === Resources.windowsPlatform)
      return `${Resources.pipePrefix}${path.win32.join(gitFolder, Resources.fsmonitorIpcFile).replaceAll(Resources.driveColon, Resources.pipeDriveColon)}`;
    return path.posix.join(gitFolder, Resources.fsmonitorIpcFile);
  }

  public static async queryAsync(endpoint: string, token: string, limit: number = Resources.fsmonitorQueryMilliseconds): Promise<FsmonitorAnswer | null> {
    const { promise, resolve } = Promise.withResolvers<FsmonitorAnswer | null>();
    const chunks: Buffer[] = [];
    const socket = connect(endpoint);
    socket.setTimeout(limit, () => resolve(null));
    socket.on("connect", () => socket.write(Buffer.concat([FsmonitorClient.packetOf(token), Buffer.from(Resources.pktLineFlush)])));
    socket.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      const answer = FsmonitorClient.parse(Buffer.concat(chunks));
      if (!Object.isNull(answer))
        resolve(answer);
    });
    socket.on("error", () => resolve(null));
    socket.on("close", () => resolve(FsmonitorClient.parse(Buffer.concat(chunks))));
    try {
      return await promise;
    }
    finally {
      socket.destroy();
    }
  }

  // A whole reply: pkt-lines ending with a flush and nothing after it, whose content is a token, a NUL, and paths that
  // each end with a NUL; null for anything else.
  public static parse(reply: Buffer): FsmonitorAnswer | null {
    const parts: Buffer[] = [];
    for (let at = 0; at + Resources.pktLineHeaderLength <= reply.length;) {
      const header = reply.subarray(at, at + Resources.pktLineHeaderLength).toString(Resources.utf8Encoding);
      if (!Resources.pktLineHeaderPattern.test(header))
        return null;
      const length = Number.parseInt(header, Resources.pktLineLengthRadix);
      if (length === 0)
        return at + Resources.pktLineHeaderLength === reply.length ? FsmonitorClient.answerOf(Buffer.concat(parts).toString(Resources.utf8Encoding)) : null;
      if (length < Resources.pktLineHeaderLength || at + length > reply.length)
        return null;
      parts.push(reply.subarray(at + Resources.pktLineHeaderLength, at + length));
      at += length;
    }
    return null;
  }

  private static answerOf(content: string): FsmonitorAnswer | null {
    const tokenEnd = content.indexOf(Resources.nulCharacter);
    if (tokenEnd <= 0 || !content.endsWith(Resources.nulCharacter))
      return null;
    const paths = tokenEnd + 1 === content.length ? [] : content.slice(tokenEnd + 1, -1).split(Resources.nulCharacter);
    return paths.includes("") ? null : new FsmonitorAnswer(content.slice(0, tokenEnd), paths);
  }

  private static packetOf(text: string): Buffer {
    const content = Buffer.from(text, Resources.utf8Encoding);
    const header = (content.length + Resources.pktLineHeaderLength).toString(Resources.pktLineLengthRadix).padStart(Resources.pktLineHeaderLength, "0");
    return Buffer.concat([Buffer.from(header), content]);
  }
}
