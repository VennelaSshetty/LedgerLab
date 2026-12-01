import app from "../app";

const server = app.listen(0, "127.0.0.1", () => {
  const address = server.address();

  if (!address || typeof address === "string") {
    process.send?.({
      type: "WORKER_ERROR",
      error: "Could not determine API worker port",
    });

    process.exitCode = 1;
    return;
  }

  process.send?.({
    type: "API_READY",
    port: address.port,
  });
});

server.on("error", (error: Error) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: error.message,
  });

  process.exitCode = 1;
});