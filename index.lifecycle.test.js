const { EventEmitter } = require("node:events");
const { startApi } = require("./index");

function createServer(order = []) {
  const server = new EventEmitter();
  server.listening = true;
  server.close = jest.fn((callback) => {
    order.push("server.close");
    server.listening = false;
    callback();
  });
  return server;
}

function createDependencies({ initializeDatabase, connectRedis } = {}) {
  const processObject = new EventEmitter();
  const order = [];
  const server = createServer(order);
  const redisClient = {
    isOpen: false,
    connect: jest.fn(async () => {
      order.push("redis.connect");
      if (connectRedis) await connectRedis();
      redisClient.isOpen = true;
    }),
    quit: jest.fn(async () => {
      order.push("redis.quit");
      redisClient.isOpen = false;
    }),
    destroy: jest.fn(),
  };
  const poolClient = {
    end: jest.fn(async () => {
      order.push("pool.end");
    }),
  };
  const initializeDatabaseMock = jest.fn(async () => {
    order.push("database.init");
    if (initializeDatabase) await initializeDatabase();
  });
  const listenServer = jest.fn(async () => {
    order.push("server.listen");
    return server;
  });
  const logger = { log: jest.fn(), error: jest.fn() };

  return {
    initializeDatabase: initializeDatabaseMock,
    listenServer,
    logger,
    order,
    poolClient,
    processObject,
    redisClient,
    server,
  };
}

describe("API lifecycle", () => {
  test("does not listen and closes resources when PostgreSQL initialization fails", async () => {
    const dependencies = createDependencies({
      initializeDatabase: async () => {
        throw new Error("PostgreSQL unavailable");
      },
    });

    await expect(
      startApi({ ...dependencies, appInstance: {}, port: 3000 }),
    ).rejects.toThrow("PostgreSQL unavailable");

    expect(dependencies.listenServer).not.toHaveBeenCalled();
    expect(dependencies.redisClient.connect).not.toHaveBeenCalled();
    expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
  });

  test("does not listen and closes resources when Redis initialization fails", async () => {
    const dependencies = createDependencies({
      connectRedis: async () => {
        throw new Error("Redis unavailable");
      },
    });

    await expect(
      startApi({ ...dependencies, appInstance: {}, port: 3000 }),
    ).rejects.toThrow("Redis unavailable");

    expect(dependencies.listenServer).not.toHaveBeenCalled();
    expect(dependencies.redisClient.quit).not.toHaveBeenCalled();
    expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
  });

  test.each(["SIGTERM", "SIGINT"])(
    "gracefully shuts down on %s and performs cleanup only once",
    async (signal) => {
      const dependencies = createDependencies();
      const api = await startApi({
        ...dependencies,
        appInstance: {},
        port: 3000,
      });

      dependencies.processObject.emit(signal);
      const firstShutdown = api.shutdown();
      const secondShutdown = api.shutdown();
      await firstShutdown;
      await secondShutdown;

      expect(firstShutdown).toBe(secondShutdown);
      expect(dependencies.server.close).toHaveBeenCalledTimes(1);
      expect(dependencies.redisClient.quit).toHaveBeenCalledTimes(1);
      expect(dependencies.poolClient.end).toHaveBeenCalledTimes(1);
      expect(dependencies.order.slice(-3)).toEqual([
        "server.close",
        "redis.quit",
        "pool.end",
      ]);
      expect(dependencies.processObject.listenerCount("SIGTERM")).toBe(0);
      expect(dependencies.processObject.listenerCount("SIGINT")).toBe(0);
    },
  );
});
