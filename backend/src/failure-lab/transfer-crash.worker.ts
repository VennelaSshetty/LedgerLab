
import app from "../app";

process.on("uncaughtException", (error) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: error.stack ?? error.message,
  });
});

process.on("unhandledRejection", (error) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: String(error),
  });
});

const server = app.listen(0, "127.0.0.1", () => {
  const address = server.address();

  if (!address || typeof address === "string") {
    process.send?.({
      type: "WORKER_ERROR",
      error: "Could not determine API worker port",
    });
    process.exit(1);
    return;
  }

  process.send?.({
    type: "API_READY",
    port: address.port,
  });
});

server.on("error", (error) => {
  process.send?.({
    type: "WORKER_ERROR",
    error: error.stack ?? error.message,
  });
});
