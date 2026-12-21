const { spawn } = require("node:child_process");

const childCommands = [
  ["api", "index.js"],
  ["worker", "worker.js"],
];

function startSupervisor({
  spawnProcess = spawn,
  processObject = process,
  shutdownTimeoutMs = 10_000,
} = {}) {
  const children = [];
  let stopping = false;
  let shutdownPromise;

  function shutdown(signal, exitCode) {
    if (shutdownPromise) return shutdownPromise;
    stopping = true;

    shutdownPromise = (async () => {
      const activeChildren = children.filter((entry) => !entry.closed);
      const closePromises = activeChildren.map((entry) => entry.closePromise);

      for (const entry of activeChildren) {
        if (!entry.exited) entry.child.kill(signal);
      }

      let timeout;
      await Promise.race([
        Promise.all(closePromises),
        new Promise((resolve) => {
          timeout = setTimeout(resolve, shutdownTimeoutMs);
        }),
      ]);
      clearTimeout(timeout);

      for (const entry of activeChildren) {
        if (!entry.closed) entry.child.kill("SIGKILL");
      }

      await Promise.all(closePromises);
      processObject.exitCode = exitCode;
      processObject.removeListener("SIGTERM", onSigterm);
      processObject.removeListener("SIGINT", onSigint);
    })();

    return shutdownPromise;
  }

  const onSigterm = () => {
    void shutdown("SIGTERM", 0);
  };
  const onSigint = () => {
    void shutdown("SIGINT", 130);
  };
  processObject.on("SIGTERM", onSigterm);
  processObject.on("SIGINT", onSigint);

  for (const [name, script] of childCommands) {
    let child;
    try {
      child = spawnProcess(processObject.execPath, [script], {
        stdio: "inherit",
      });
    } catch (error) {
      console.error(`Could not start ${name}:`, error);
      void shutdown("SIGTERM", 1);
      break;
    }

    let resolveClose;
    const entry = {
      name,
      child,
      exited: false,
      closed: false,
      closePromise: new Promise((resolve) => {
        resolveClose = resolve;
      }),
    };
    children.push(entry);

    child.once("exit", () => {
      entry.exited = true;
    });
    child.once("close", () => {
      entry.exited = true;
      entry.closed = true;
      resolveClose();
    });
    child.once("error", (error) => {
      if (stopping) return;
      console.error(`${name} failed to start:`, error);
      void shutdown("SIGTERM", 1);
    });
    child.once("exit", (code, signal) => {
      if (stopping) return;
      console.error(
        `${name} exited unexpectedly (code=${code}, signal=${signal})`,
      );
      void shutdown("SIGTERM", 1);
    });
  }

  return { children, shutdown };
}

if (require.main === module) {
  startSupervisor();
}

module.exports = startSupervisor;
