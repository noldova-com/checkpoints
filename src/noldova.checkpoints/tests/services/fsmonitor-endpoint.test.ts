/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { access, lstat, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import "@noldova/context.core";

import { FsmonitorEndpoint } from "../../src/services/fsmonitor-endpoint.ts";
import { LinkFixture } from "../fixtures/link.fixture.ts";

const withoutLinks = await LinkFixture.withoutLinksAsync();

describe("FsmonitorEndpoint", { concurrency: true }, () => {
  it("reaches a socket whose path fits as it is, and a Windows pipe whatever its length, through no link", async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fse-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const long = path.join(folder, "s".repeat(120));
    await mkdir(long);

    const endpoints = [await FsmonitorEndpoint.openAsync(folder, "linux"), await FsmonitorEndpoint.openAsync(long, "win32")];
    await Promise.all(endpoints.map(async u => await u.closeAsync()));

    assert.deepEqual(endpoints.map(u => u.path.endsWith("fsmonitor--daemon.ipc")), [true, true]);
    assert.equal(endpoints[0]?.path, path.posix.join(folder, "fsmonitor--daemon.ipc"));
    assert.ok(endpoints[1]?.path.startsWith("\\\\.\\pipe\\"));
  });

  it("puts the link in the temporary folder while a link there fits in 103 bytes, and in /tmp past that", () => {
    const fits = "/" + "t".repeat(55);
    assert.deepEqual([fits, `${fits}t`].map(u => FsmonitorEndpoint.linkBaseOf(u)), [fits, "/tmp"]);
  });

  it("reaches a socket whose path is past 103 bytes through a link in its own temporary folder, which closing removes", { skip: withoutLinks }, async t => {
    const folder = await realpath(await mkdtemp(path.join(tmpdir(), "fse-")));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const gitFolder = path.join(folder, "g".repeat(110 - folder.length));
    await mkdir(gitFolder);

    const endpoint = await FsmonitorEndpoint.openAsync(gitFolder, "linux");
    const isLink = (await lstat(endpoint.path)).isSymbolicLink();
    await endpoint.closeAsync();

    assert.deepEqual([isLink, path.dirname(path.dirname(endpoint.path)), Buffer.byteLength(endpoint.path) <= 103], [true, FsmonitorEndpoint.linkBaseOf(tmpdir()), true]);
    await assert.rejects(access(path.dirname(endpoint.path)), { code: "ENOENT" });
  });
});
