import test from "node:test";
import assert from "node:assert/strict";
import {
  cancelQueuedMediaResource,
  getMediaResourceSchedulerStats,
  scheduleMediaResource,
} from "./mediaResourceScheduler.js";

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("shared media scheduler deduplicates work and promotes queued priority", async () => {
  const gates = [deferred(), deferred(), deferred()];
  const blockers = gates.map((gate, index) =>
    scheduleMediaResource("scheduler-blocker-" + index, 100, () => gate.promise)
  );
  await Promise.resolve();

  const order = [];
  const background = scheduleMediaResource("scheduler-background", 10, async () => {
    order.push("background");
    return "background";
  });
  const visible = scheduleMediaResource("scheduler-visible", 80, async () => {
    order.push("visible");
    return "visible";
  });
  const promoted = scheduleMediaResource("scheduler-background", 90, async () => {
    order.push("duplicate");
    return "duplicate";
  });

  assert.equal(background, promoted, "duplicate resource keys share one promise");
  gates.forEach((gate) => gate.resolve("released"));
  await Promise.all(blockers);
  assert.deepEqual(await Promise.all([background, visible]), ["background", "visible"]);
  assert.deepEqual(order, ["background", "visible"]);
  assert.equal(getMediaResourceSchedulerStats().pending, 0);
});

test("shared media scheduler can cancel queued obsolete work", async () => {
  const gates = [deferred(), deferred(), deferred()];
  const blockers = gates.map((gate, index) =>
    scheduleMediaResource("scheduler-cancel-blocker-" + index, 100, () => gate.promise)
  );
  await Promise.resolve();

  let ran = false;
  const queued = scheduleMediaResource("scheduler-obsolete", 10, () => {
    ran = true;
    return true;
  });
  assert.equal(cancelQueuedMediaResource("scheduler-obsolete"), true);
  assert.deepEqual(await queued, { skipped: true, reason: "cancelled" });
  gates.forEach((gate) => gate.resolve("released"));
  await Promise.all(blockers);
  assert.equal(ran, false);
});
