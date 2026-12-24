import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
writeFileSync(
  ".env",
  [
    "MASTER_KEY=" + randomBytes(32).toString("base64"),
    "MONGO_ROOT_PASSWORD=" + randomBytes(24).toString("hex"),
    "MONGO_APP_PASSWORD=" + randomBytes(24).toString("hex"),
    "PUBLIC_URL=http://localhost:4120",
    "",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(
  "Created local Compose credentials. Keep .env private and backed up.",
);
