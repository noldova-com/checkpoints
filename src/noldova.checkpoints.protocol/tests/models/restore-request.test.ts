/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FolderReference, InvalidPlanStateException, RestorePlan, RestoreRequest } from "@noldova/checkpoints.protocol";
import { JsonException } from "@noldova/context.json";

describe("RestoreRequest", { concurrency: true }, () => {
  const folder = new FolderReference("project-1", "/work/project");
  const folderJson = { identity: "project-1", path: "/work/project" };
  const planJson = { checkpoint: "019a0b6c-7d1e-7f00-8abc-0123456789ab", steps: [], stays: [], bytesToWrite: 0, spaceNeeded: 0, state: "a".repeat(64), paths: null, earlierPaths: [] };

  it("writes and reads its folder and plan", () => {
    const request = new RestoreRequest(folder, RestorePlan.fromJson(planJson));

    assert.deepEqual(request.toJson(), { folder: folderJson, plan: planJson });
    assert.deepEqual(RestoreRequest.fromJson({ folder: folderJson, plan: planJson }), request);
  });

  it("asks for the restore's undo only when wanted, writing the field only then, and reads a request without it as not asking", () => {
    const request = new RestoreRequest(folder, RestorePlan.fromJson(planJson), true);

    assert.deepEqual(request.toJson(), { folder: folderJson, plan: planJson, withUndo: true });
    assert.deepEqual(RestoreRequest.fromJson({ folder: folderJson, plan: planJson, withUndo: true }), request);
    assert.equal(RestoreRequest.fromJson({ folder: folderJson, plan: planJson, withUndo: false }).withUndo, false);
    assert.equal(new RestoreRequest(folder, RestorePlan.fromJson(planJson)).withUndo, false);
    assert.throws(() => RestoreRequest.fromJson({ folder: folderJson, plan: planJson, withUndo: "yes" }), JsonException);
  });

  it("refuses JSON with another field, or a plan that isn't one", () => {
    assert.throws(() => RestoreRequest.fromJson({ folder: folderJson, plan: planJson, checkpoint: planJson.checkpoint }), new JsonException("The field is not part of this message, which accepts no unknown fields.", "RestoreRequest.checkpoint"));
    assert.throws(() => RestoreRequest.fromJson({ folder: folderJson, plan: { ...planJson, state: "x" } }), new InvalidPlanStateException("x"));
  });

  it("refuses JSON missing any of its fields", () => {
    const json = { folder: folderJson, plan: planJson };

    for (const field of Object.keys(json))
      assert.throws(() => RestoreRequest.fromJson(Object.fromEntries(Object.entries(json).filter(([key]) => key !== field))), new JsonException("The field is required.", `RestoreRequest.${field}`));
  });
});
