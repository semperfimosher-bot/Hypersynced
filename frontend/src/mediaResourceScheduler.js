const MAX_CONCURRENT_MEDIA_RESOURCES = 3;
const MAX_QUEUED_MEDIA_RESOURCES = 512;

const queue = [];
const tasks = new Map();
let activeCount = 0;
let sequence = 0;

function sortQueue() {
  queue.sort((left, right) =>
    right.priority - left.priority || left.sequence - right.sequence
  );
}

function pump() {
  while (activeCount < MAX_CONCURRENT_MEDIA_RESOURCES && queue.length) {
    const item = queue.shift();
    if (!item || item.cancelled) continue;
    item.started = true;
    activeCount += 1;

    Promise.resolve()
      .then(item.run)
      .then(item.resolve, item.reject)
      .finally(() => {
        activeCount = Math.max(0, activeCount - 1);
        if (tasks.get(item.key) === item) tasks.delete(item.key);
        pump();
      });
  }
}

export function scheduleMediaResource(key, priority, run) {
  const normalizedKey = String(key ?? "").trim();
  if (!normalizedKey || typeof run !== "function") {
    return Promise.resolve({ skipped: true, reason: "invalid-task" });
  }

  const weight = Number(priority) || 0;
  const existing = tasks.get(normalizedKey);
  if (existing) {
    if (!existing.started && weight > existing.priority) {
      existing.priority = weight;
      sortQueue();
      pump();
    }
    return existing.promise;
  }

  if (queue.length >= MAX_QUEUED_MEDIA_RESOURCES && weight < 80) {
    return Promise.resolve({ skipped: true, reason: "queue-full" });
  }

  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  const item = {
    key: normalizedKey,
    priority: weight,
    sequence: sequence++,
    run,
    promise,
    resolve,
    reject,
    started: false,
    cancelled: false,
  };

  tasks.set(normalizedKey, item);
  queue.push(item);
  sortQueue();
  pump();
  return promise;
}

export function cancelQueuedMediaResource(key) {
  const normalizedKey = String(key ?? "").trim();
  const item = tasks.get(normalizedKey);
  if (!item || item.started) return false;
  item.cancelled = true;
  tasks.delete(normalizedKey);
  const index = queue.indexOf(item);
  if (index >= 0) queue.splice(index, 1);
  item.resolve({ skipped: true, reason: "cancelled" });
  pump();
  return true;
}

export function getMediaResourceSchedulerStats() {
  return {
    active: activeCount,
    queued: queue.length,
    pending: tasks.size,
    concurrency: MAX_CONCURRENT_MEDIA_RESOURCES,
  };
}
