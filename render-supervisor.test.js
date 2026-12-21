const { EventEmitter } = require("node:events");
const startSupervisor = require("./render-supervisor");

afterEach(() => {
  jest.restoreAllMocks();
});

function createChild({ exitsOnSignal = true } = {}) {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  child.kill = jest.fn((signal) => {
    if (exitsOnSignal || signal === "SIGKILL") {
      child.signalCode = signal;
      process.nextTick(() => {
        child.emit("exit", null, signal);
        child.emit("close", null, signal);
      });
    }
    return true;
  });
  return child;
}

function createHarness({ exitsOnSignal = true, shutdownTimeoutMs } = {}) {
  const processObject = new EventEmitter();
  processObject.execPath = "/fake/node";
  processObject.exitCode = undefined;
  const spawned = [];
  const spawnProcess = jest.fn(() => {
    const child = createChild({ exitsOnSignal });
    spawned.push(child);
    return child;
  });
  const supervisor = startSupervisor({
    spawnProcess,
    processObject,
    shutdownTimeoutMs,
  });

  return { processObject, spawnProcess, spawned, supervisor };
}

describe("Render process supervisor", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  test("starts the API and worker with inherited output", () => {
    const { spawnProcess, spawned } = createHarness();

    expect(spawnProcess).toHaveBeenNthCalledWith(
      1,
      "/fake/node",
      ["index.js"],
      { stdio: "inherit" },
    );
    expect(spawnProcess).toHaveBeenNthCalledWith(
      2,
      "/fake/node",
      ["worker.js"],
      { stdio: "inherit" },
    );
    expect(spawned).toHaveLength(2);
  });

  test.each([
    ["SIGTERM", 0],
    ["SIGINT", 130],
  ])("forwards %s to both children", async (signal, exitCode) => {
    const { processObject, spawned, supervisor } = createHarness();

    processObject.emit(signal);
    await supervisor.shutdown(signal, exitCode);

    for (const child of spawned) {
      expect(child.kill).toHaveBeenCalledWith(signal);
    }
    expect(processObject.exitCode).toBe(exitCode);
  });

  test("stops the other child and exits non-zero after an unexpected exit", async () => {
    const { processObject, spawned, supervisor } = createHarness();
    const [exitedChild, runningChild] = spawned;

    exitedChild.exitCode = 0;
    exitedChild.emit("exit", 0, null);
    exitedChild.emit("close", 0, null);
    await supervisor.shutdown("SIGTERM", 1);

    expect(runningChild.kill).toHaveBeenCalledWith("SIGTERM");
    expect(processObject.exitCode).toBe(1);
  });

  test("stops the other child after a startup error", async () => {
    const { processObject, spawned, supervisor } = createHarness();
    const [failedChild, runningChild] = spawned;

    failedChild.emit("error", new Error("spawn failed"));
    failedChild.emit("close", -2, null);
    await supervisor.shutdown("SIGTERM", 1);

    expect(runningChild.kill).toHaveBeenCalledWith("SIGTERM");
    expect(processObject.exitCode).toBe(1);
  });

  test("exits non-zero when spawn throws synchronously", async () => {
    const processObject = new EventEmitter();
    processObject.execPath = "/fake/node";
    processObject.exitCode = undefined;
    const spawnProcess = jest.fn(() => {
      throw new Error("spawn failed");
    });
    const supervisor = startSupervisor({ spawnProcess, processObject });

    await supervisor.shutdown("SIGTERM", 1);

    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(processObject.exitCode).toBe(1);
  });

  test("force-kills children that do not stop within the grace period", async () => {
    const { processObject, spawned, supervisor } = createHarness({
      exitsOnSignal: false,
      shutdownTimeoutMs: 10,
    });

    processObject.emit("SIGTERM");
    await supervisor.shutdown("SIGTERM", 0);

    for (const child of spawned) {
      expect(child.kill).toHaveBeenCalledWith("SIGKILL");
    }
  });
});
