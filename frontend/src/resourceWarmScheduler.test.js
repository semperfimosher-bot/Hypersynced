import assert from "node:assert/strict";
import test from "node:test";

test("shared warm scheduler deduplicates tasks and promotes urgent work", async () => {
  const scheduler = await import(`./resourceWarmScheduler.js?promotion=${Date.now()}`);
  const gate = {};
  gate.promise = new Promise((resolve) => { gate.release = resolve; });
  const started = [];
  const blockers = [0, 1, 2].map((index) => scheduler.enqueueResourceWarmTask(
    `scheduler-blocker-${index}`,
    { owner: "test", priority: 50, run: async () => { started.push(`blocker-${index}`); await gate.promise; } },
  ));
  await new Promise((resolve) => setImmediate(resolve));

  let backgroundRan = false;
  let urgentRan = false;
  const background = scheduler.enqueueResourceWarmTask("scheduler-promoted-item", {
    owner: "background",
    priority: 1,
    run: async () => { backgroundRan = true; },
  });
  const urgent = scheduler.enqueueResourceWarmTask("scheduler-promoted-item", {
    owner: "playback",
    priority: 100,
    run: async () => { urgentRan = true; },
  });
  assert.equal(background.accepted, true);
  assert.equal(urgent.accepted, true);
  assert.equal(background.promise, urgent.promise);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(urgentRan, true, "urgent playback warming uses the reserved slot while background work is active");
  assert.equal(backgroundRan, false, "the promoted task replaces the queued background callback");

  gate.release();
  await Promise.all([...blockers.map((task) => task.promise), urgent.promise]);
  assert.equal(backgroundRan, false);
  assert.equal(urgentRan, true);
});

test("shared warm scheduler caps concurrency and can cancel queued owner work", async () => {
  const scheduler = await import(`./resourceWarmScheduler.js?concurrency=${Date.now()}`);
  const gate = {};
  gate.promise = new Promise((resolve) => { gate.release = resolve; });
  let active = 0;
  let maximum = 0;
  const blockers = Array.from({ length: 3 }, (_, index) =>
    scheduler.enqueueResourceWarmTask(`scheduler-cap-${index}`, {
      owner: "cap-test",
      priority: 50,
      run: async () => {
        active += 1;
        maximum = Math.max(maximum, active);
        await gate.promise;
        active -= 1;
      },
    }),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(scheduler.getResourceWarmSchedulerState().active, 2, "background warming leaves one slot reserved for imminent playback");
  assert.equal(scheduler.getResourceWarmSchedulerState().activeBackground, 2);

  const queued = scheduler.enqueueResourceWarmTask("scheduler-cancel-me", {
    owner: "cancel-test",
    priority: 10,
    run: async () => assert.fail("cancelled warm work must not run"),
  });
  assert.equal(scheduler.cancelQueuedResourceWarmTasks("cancel-test"), 1);
  assert.equal((await queued.promise).reason, "cancelled");
  gate.release();
  await Promise.all(blockers.map((task) => task.promise));
  assert.equal(maximum, 2, "background warming never consumes the playback-reserved slot");
  assert.equal(scheduler.getResourceWarmSchedulerState().active, 0);
});
