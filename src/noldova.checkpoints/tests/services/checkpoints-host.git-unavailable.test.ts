/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CaptureOutcome, CaptureRequest } from "@noldova/checkpoints.protocol";
import { type OwnedProcess, ProcessRequest } from "@noldova/desktop.runtime";

import { CheckpointsContext } from "../fixtures/checkpoints-context.fixture.ts";
import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

const loaderError = "git: /lib/libc.so.6: version `GLIBC_2.34' not found";

function isVersion(request: ProcessRequest): boolean {
  return request.arguments[0] === "--version";
}

describe("CheckpointsHost whose Git doesn't start", { concurrency: true }, () => {
  for (const [name, failAsync, reason] of [
    ["the system refuses to start it", () => Promise.reject(new Error("spawn EACCES")), "spawn EACCES"],
    ["it ends at once with an error", (context: CheckpointsContext, request: ProcessRequest) => context.startProcessAsync(new ProcessRequest(process.execPath,
      ["-e", `process.stderr.write(${JSON.stringify(loaderError)}); process.exitCode = 1;`], request.workingFolder)), `Git's --version failed with exit code 1: ${loaderError}`]
  ] as const)
    it(`answers GitUnavailable and logs why when ${name}, and captures once it starts`, async t => {
      const harness = await CheckpointsHarness.startAsync(t);
      const starter = await CheckpointsHarness.startAsync(t);
      await harness.writeAsync("a.txt", "alpha");
      let starts = false;
      harness.context.answer("startProcessAsync", (request: ProcessRequest): Promise<OwnedProcess> =>
        starts ? starter.context.startProcessAsync(request) : failAsync(starter.context, request));

      const refused = await harness.captureAsync("First");
      const messages = CheckpointsContext.messagesOf(harness.context.log);
      starts = true;
      const taken = await harness.captureAsync("Second");

      assert.deepEqual([refused.outcome, refused.checkpoint], [CaptureOutcome.GitUnavailable, null]);
      assert.ok(messages.some(u => u.startsWith("No checkpoint of the folder project-1 was taken (") && u.endsWith(`), because Git didn't start: ${reason}`)),
        messages.join("\n"));
      assert.deepEqual([taken.outcome, (await harness.listAsync()).map(u => u.label)], [CaptureOutcome.Captured, ["Second"]]);
    });

  it("logs the failure the capture ended with beside the reason Git doesn't start", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const failure = Object.assign(new TypeError("The command failed."), { code: "ERR_INVALID_ARG_TYPE" });
    harness.context.answer("startProcessAsync", (request: ProcessRequest): Promise<OwnedProcess> =>
      Promise.reject(isVersion(request) ? new Error("spawn EACCES") : failure));

    const refused = await harness.captureAsync(null);

    assert.equal(refused.outcome, CaptureOutcome.GitUnavailable);
    assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("No checkpoint of")),
      ["No checkpoint of the folder project-1 was taken (TypeError ERR_INVALID_ARG_TYPE), because Git didn't start: spawn EACCES"]);
  });

  it("throws a capture's failure as it is while Git starts", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    const starter = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const failure = new Error("The command failed.");
    harness.context.answer("startProcessAsync", (request: ProcessRequest): Promise<OwnedProcess> =>
      isVersion(request) ? starter.context.startProcessAsync(request) : Promise.reject(failure));

    await assert.rejects(harness.captureAsync(null), failure);

    assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("No checkpoint of")), []);
  });

  it("gives a cancel's reason when the cancel comes while it asks whether Git starts", async t => {
    const harness = await CheckpointsHarness.startAsync(t);
    await harness.writeAsync("a.txt", "alpha");
    const cancel = new AbortController();
    const reason = new Error("cancelled by its caller");
    harness.context.answer("startProcessAsync", (request: ProcessRequest): Promise<OwnedProcess> => {
      if (isVersion(request))
        cancel.abort(reason);
      return Promise.reject(new Error("spawn EACCES"));
    });

    await assert.rejects(harness.service.captureAsync(new CaptureRequest(harness.reference, null, null, null), cancel.signal), reason);

    assert.deepEqual(CheckpointsContext.messagesOf(harness.context.log).filter(u => u.startsWith("No checkpoint of")), []);
  });
});
