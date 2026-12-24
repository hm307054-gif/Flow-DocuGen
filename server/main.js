import { createApp } from "./app.js";
const { app, close } = await createApp();
const port = Number(process.env.PORT || 4120);
const server = app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log(
    "Flow DocuGen running at " +
      (process.env.PUBLIC_URL || "http://localhost:" + port),
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () =>
    server.close(async () => {
      await close();
      process.exit(0);
    }),
  );
