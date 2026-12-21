const { EventEmitter } = require("node:events");
const { runWorker } = require("./worker");

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function createDependencies(brPop) {
  const processObject = new EventEmitter();
  const redisClient = {
    isOpen: true,
    connect: jest.fn(async () => {}),
    brPop: jest.fn(brPop),
    quit: jest.fn(async () => {
      redisClient.isOpen = false;
    }),
    destroy: jest.fn(),
  };
  const poolClient = {
    end: jest.fn(async () => {}),
    query: jest.fn(async () => {}),
  };
  const logger = { log: jest.fn(), error: jest.fn() };

  return { logger, poolClient, processObject, redisClient };
}

describe("Worker lifecycle", () => {
  test("uses a finite BRPOP timeout and exits cleanly on SIGINT", async () => {
    const pop = deferred();
    const dependencies = createDependencies(() => pop.promise);
    const worker = runWorker({
      ...dependencies,
      blockTimeoutSeconds: 1,
      workDelayMs: 0,
    });

    await Promise.resolve();
    dependencies.processObject.emit("SIGINT");
    pop.resolve(null);
    await worker;

    expect(dependencies.redisClient.brPop).toHaveBeenCalledWith(
      "click_events",
      1,
    );
    expect(dependencies.redisClient.quit).toHaveBeenCalledTimes(1);
    expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
  });

  test("finishes an already-popped event before closing dependencies on SIGTERM", async () => {
    const pop = deferred();
    const popStarted = deferred();
    const query = deferred();
    const queryStarted = deferred();
    const dependencies = createDependencies(() => {
      popStarted.resolve();
      return pop.promise;
    });
    dependencies.poolClient.query.mockImplementation(() => {
      queryStarted.resolve();
      return query.promise;
    });

    const worker = runWorker({
      ...dependencies,
      workDelayMs: 0,
    });

    await popStarted.promise;
    dependencies.processObject.emit("SIGTERM");
    pop.resolve({ element: "abc123" });
    await queryStarted.promise;

    expect(dependencies.poolClient.query).toHaveBeenCalledWith(
      "UPDATE urls SET clicks = clicks + 1 WHERE code = $1",
      ["abc123"],
    );
    expect(dependencies.redisClient.quit).not.toHaveBeenCalled();
    expect(dependencies.poolClient.end).not.toHaveBeenCalled();

    query.resolve();
    await worker;

    expect(dependencies.redisClient.quit).toHaveBeenCalledTimes(1);
    expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
  });

  test("closes the pool if Redis startup fails", async () => {
    const dependencies = createDependencies(jest.fn());
    dependencies.redisClient.connect.mockRejectedValueOnce(
      new Error("Redis unavailable"),
    );

    await expect(
      runWorker({ ...dependencies, workDelayMs: 0 }),
    ).rejects.toThrow("Redis unavailable");

    expect(dependencies.redisClient.brPop).not.toHaveBeenCalled();
    expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
  });
});
