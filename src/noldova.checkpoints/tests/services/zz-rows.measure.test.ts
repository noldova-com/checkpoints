/**
 * @license
 * Copyright (c) Noldova.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 */

import { performance } from "node:perf_hooks";
import { describe, it } from "node:test";

import { CheckpointsHarness } from "../fixtures/checkpoints-harness.fixture.ts";

// Scratch timing for checkpoints#103 rows 1 and 2; not committed.
describe("Rows 1 and 2 timing", () => {
  for (const earlier of [false])
    it(`times compare and whole preview of a paths checkpoint, ${earlier ? "after" : "with no"} earlier whole capture`, { timeout: 900_000 }, async t => {
      const harness = await CheckpointsHarness.startAsync(t);
      const small = Buffer.alloc(4096, 97);
      const large = Buffer.alloc(5 * 1024 * 1024, 98);
      for (let folder = 0; folder < 200; folder++)
        for (let file = 0; file < 100; file++)
          await harness.writeAsync(`src/p${folder}/f${file}.cs`, small);
      for (let file = 0; file < (earlier ? 0 : 200); file++)
        await harness.writeAsync(`bin/Debug/a${file}.dll`, large);
      await harness.writeAsync("src/Forms/Service.cs", "edited\n".repeat(500));
      const catchUp = (): void => harness.clock.tick(Math.max(0, Date.now() + 3000 - harness.clock.now()));
      const tag = earlier ? "after-whole" : "fresh";
      const timed = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
        catchUp();
        const started = performance.now();
        const result = await run();
        console.log(`TIMING ${tag} ${name} ${Math.round(performance.now() - started)} ms`);
        return result;
      };

      const wholeCheckpoint = earlier ? await timed("capture-whole", () => harness.checkpointAsync("Whole")) : null;
      const checkpoint = await timed("capture-paths", () => harness.checkpointAsync("Before discarding", ["src/Forms/Service.cs"]));
      await harness.writeAsync("src/Forms/Service.cs", "head\n");
      const compared = await timed("compare-with-folder", () => harness.compareAsync(checkpoint, null));
      console.log(`TIMING ${tag} compare-method ${compared.method} changes ${compared.changes.length}`);
      const again = await timed("compare-with-folder-again", () => harness.compareAsync(checkpoint, null));
      console.log(`TIMING ${tag} compare-again-method ${again.method} changes ${again.changes.length}`);
      const whole = await timed("preview-whole", () => harness.previewAsync(checkpoint));
      console.log(`TIMING ${tag} preview-whole-steps ${JSON.stringify(whole).length}`);
      await timed("preview-whole-again", () => harness.previewAsync(checkpoint));
      await timed("preview-paths", () => harness.previewAsync(checkpoint, ["src/Forms/Service.cs"]));
      if (!Object.isNull(wholeCheckpoint)) {
        await timed("preview-whole-of-whole", () => harness.previewAsync(wholeCheckpoint));
        await timed("compare-whole-with-folder", () => harness.compareAsync(wholeCheckpoint, null));
      }
    });
});
