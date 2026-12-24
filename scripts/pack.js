import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
mkdirSync("artifacts", { recursive: true });
const files = [
  "src",
  "server",
  "scripts",
  "public",
  "renderer",
  "tests",
  "examples",
  "docs",
  ".github",
  ".prettierignore",
  ".env.example",
  ".dockerignore",
  ".gitignore",
  "README.md",
  "SECURITY.md",
  "Dockerfile",
  "compose.yaml",
  "index.html",
  "vite.config.js",
  "shared.js",
  "package.json",
  "package-lock.json",
  "Start Flow DocuGen.cmd",
];
execFileSync("tar", ["-czf", "artifacts/flow-docugen-source.tgz", ...files], {
  stdio: "inherit",
});
console.log("Saved artifacts/flow-docugen-source.tgz");
