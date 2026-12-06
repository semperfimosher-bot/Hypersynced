const MAX_CONCURRENT_WARM_TASKS = 3;
// Keep one slot available for the imminent next-track first-chunk request.
// Artwork and library prewarming can occupy at most two slots together.
const MAX_BACKGROUND_WARM_TASKS = 2;
const RESERVED_PRIORITY = 90;
const MAX_QUEUED_WARM_TASKS = 240;

const tasks = new Map();
let queue = [];
let activeCount = 0;
let activeBackgroundCount = 0;
let nextSequence = 0;

function sortQueue() {
  queue.sort((left, right) =>
    right.priority - left.priority || left.sequence - right.sequence
  );
}

function settleSkipped(task, reason) {
  tasks.delete(task.key);
  task.resolve({ skipped: true, reason });
}

function pump() {
  sortQueue();
  while (activeCount < MAX_CONCURRENT_WARM_TASKS && queue.length) {
    const nextIndex = queue.findIndex((candidate) =>
      candidate.priority >= RESERVED_PRIORITY ||
      activeBackgroundCount < MAX_BACKGROUND_WARM_TASKS
    );
    if (nextIndex < 0) break;
    const [task] = queue.splice(nextIndex, 1);
    if (tasks.get(task.key) !== task) continue;
    task.state = "active";
    task.background = task.priority < RESERVED_PRIORITY;
    activeCount += 1;
    if (task.background) activeBackgroundCount += 1;

    Promise.resolve()
      .then(() => task.run())
      .then(task.resolve, task.reject)
      .finally(() => {
        if (tasks.get(task.key) === task) tasks.delete(task.key);
        activeCount = Math.max(0, activeCount - 1);
        if (task.background) activeBackgroundCount = Math.max(0, activeBackgroundCount - 1);
        pump();
      });
  }
}

export function enqueueResourceWarmTask(
  key,
  { priority = 0, owner = "default", run } = {},
) {
  const resourceKey = String(key ?? "").trim();
  if (!resourceKey || typeof run !== "function") {
    return { accepted: false, promise: Promise.resolve(false) };
  }

  const numericPriority = Number.isFinite(Number(priority)) ? Number(priority) : 0;
  const existing = tasks.get(resourceKey);

  if (existing) {
    existing.owners.add(owner);
    if (existing.state === "queued" && numericPriority > existing.priority) {
      existing.priority = numericPriority;
      existing.run = run;
      existing.sequence = nextSequence++;
      sortQueue();
      pump();
    }
    return { accepted: true, promise: existing.promise };
  }

  if (queue.length >= MAX_QUEUED_WARM_TASKS) {
    sortQueue();
    const lowest = queue[queue.length - 1];
    if (!lowest || lowest.priority >= numericPriority) {
      return { accepted: false, promise: Promise.resolve({ skipped: true, reason: "queue-full" }) };
    }
    queue.pop();
    settleSkipped(lowest, "queue-priority");
  }

  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  const task = {
    key: resourceKey,
    priority: numericPriority,
    owners: new Set([owner]),
    run,
    sequence: nextSequence++,
    state: "queued",
    promise,
    resolve,
    reject,
  };

  tasks.set(resourceKey, task);
  queue.push(task);
  pump();
  return { accepted: true, promise };
}

export function cancelQueuedResourceWarmTasks(owner) {
  let cancelled = 0;
  for (const task of [...queue]) {
    if (!task.owners.has(owner)) continue;
    task.owners.delete(owner);
    if (task.owners.size) continue;
    queue = queue.filter((candidate) => candidate !== task);
    settleSkipped(task, "cancelled");
    cancelled += 1;
  }
  return cancelled;
}

export function getResourceWarmSchedulerState() {
  return {
    active: activeCount,
    activeBackground: activeBackgroundCount,
    queued: queue.length,
    maxConcurrent: MAX_CONCURRENT_WARM_TASKS,
    maxBackground: MAX_BACKGROUND_WARM_TASKS,
  };
}
