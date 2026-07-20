export function createProfileOperationCoordinator() {
  const queues = new Map();

  function run(profileId, operation) {
    const previous = queues.get(profileId) || Promise.resolve();
    const current = previous.catch(() => {}).then(operation);
    let tracked;
    tracked = current.finally(() => {
      if (queues.get(profileId) === tracked) queues.delete(profileId);
    });
    queues.set(profileId, tracked);
    return tracked;
  }

  return { run };
}
