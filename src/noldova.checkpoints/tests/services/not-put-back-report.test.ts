/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import { FilesNotPutBack, FilesNotPutBackEvent } from "@noldova/checkpoints.protocol";
import type { JsonValue } from "@noldova/context.json";
import { EventChannel } from "@noldova/desktop.runtime";
import { FakeModuleLog } from "@noldova/desktop.runtime/testing";

import { NotPutBackReport } from "../../src/services/not-put-back-report.ts";
import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";

describe("NotPutBackReport", { concurrency: true }, () => {
  const createFolderAsync = async (t: TestContext): Promise<string> => {
    const folder = await mkdtemp(path.join(tmpdir(), "not-put-back-"));
    t.after(async () => await rm(folder, { recursive: true, force: true }));
    return folder;
  };
  const eventOf = (identity: string, ...folders: readonly string[]): FilesNotPutBackEvent => new FilesNotPutBackEvent(identity, folders.map(t => new FilesNotPutBack(t, ["a.txt"])));
  const noteOf = (root: string, identity: string): string => path.join(root, "not-put-back", `${identity}.json`);
  const goneAsync = async (file: string): Promise<void> => {
    while (existsSync(file))
      await setImmediate();
  };
  const reportOf = (root: string, published: JsonValue[] = [], log: FakeModuleLog = new FakeModuleLog()): NotPutBackReport =>
    new NotPutBackReport(new EventChannel(t => published.push(t), () => undefined), root, log);

  it("raises the event alone while no one listens, and keeps no note", async t => {
    const root = await createFolderAsync(t);
    const published: JsonValue[] = [];
    const report = reportOf(root, published);
    report.listen(() => assert.fail("It was let go of."))();

    await report.tellAsync(eventOf("project-1", "Files not put back"));
    report.handOver("project-1");

    assert.deepEqual([published, existsSync(path.join(root, "not-put-back"))], [[eventOf("project-1", "Files not put back").toJson()], false]);
  });

  it("tells each listener while another is slow or fails, keeps the names until every one took them, and tells what came meanwhile after them", async t => {
    const root = await createFolderAsync(t);
    const report = reportOf(root);
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    const heard: FilesNotPutBackEvent[] = [];
    report.listen(() => held);
    report.listen(event => event.notPutBack.length === 1 ? Promise.reject(new Error("The first is refused.")) : undefined);
    report.listen(event => void heard.push(event));

    await report.tellAsync(eventOf("project-1", "Files not put back"));
    await report.tellAsync(eventOf("project-1", "Files not put back 2", "Files not put back"));
    const [early, noted] = [heard.length, JSON.parse(await readFile(noteOf(root, "project-1"), "utf8"))];
    release();
    await goneAsync(noteOf(root, "project-1"));

    const both = eventOf("project-1", "Files not put back 2", "Files not put back");
    assert.deepEqual([early, noted], [1, both.toJson()]);
    assert.deepEqual(heard, [eventOf("project-1", "Files not put back"), both]);
  });

  it("tells a listener what an earlier run still owed, and adds what comes to it", async t => {
    const root = await createFolderAsync(t);
    await mkdir(path.join(root, "not-put-back"));
    for (const identity of ["project-1", "project-2"])
      await writeFile(noteOf(root, identity), JSON.stringify(eventOf(identity, "Files not put back").toJson()));
    await writeFile(path.join(root, "not-put-back", "project-3.json.tmp"), "cut o");
    await writeFile(noteOf(root, "project-4"), "cut o");
    const log = new FakeModuleLog();
    const report = reportOf(root, [], log);
    const heard: string[] = [];
    report.listen(event => void heard.push(`${event.identity}: ${event.notPutBack.map(u => u.folder).join()}`));

    await report.tellAsync(eventOf("project-1", "Files not put back 2"));
    await Promise.all([goneAsync(noteOf(root, "project-1")), goneAsync(noteOf(root, "project-2"))]);

    assert.deepEqual([...new Set(heard)].filter(u => !u.startsWith("project-1")), ["project-2: Files not put back"]);
    assert.ok(heard.some(u => u.startsWith("project-1: Files not put back")));
    assert.ok(heard.some(u => u.endsWith("Files not put back 2")));
    assert.deepEqual(CheckpointsContext.messagesOf(log).map(u => u.split(":")[0]), ["The note of the files a restore of the folder project-4 couldn't put back can't be read or changed"]);
  });

  it("tells a listener all the same when it can't keep the note, and writes that to the log", async t => {
    const root = await createFolderAsync(t);
    await writeFile(path.join(root, "not-put-back"), "a file");
    const log = new FakeModuleLog();
    const { promise: taken, resolve: take } = Promise.withResolvers<FilesNotPutBackEvent>();
    const report = reportOf(root, [], log);
    report.listen(take);

    await report.tellAsync(eventOf("project-1", "Files not put back"));

    assert.deepEqual(await taken, eventOf("project-1", "Files not put back"));
    assert.ok(CheckpointsContext.messagesOf(log)[0]?.startsWith("The note of the files a restore of the folder project-1 couldn't put back can't be read or changed: "));
  });
});
