import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const frontendDir = resolve(scriptDir, "..");
const repositoryDir = resolve(frontendDir, "..");
const backendDir = join(repositoryDir, "backend");
const candidates = [
  process.env.BACKEND_PYTHON,
  join(backendDir, ".venv", "Scripts", "python.exe"),
  join(backendDir, ".venv", "bin", "python"),
  "python",
].filter(Boolean);
const python = candidates.find((candidate) => candidate === "python" || existsSync(candidate));

if (!python) {
  throw new Error("Python executable not found. Set BACKEND_PYTHON.");
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

const schemaFile = join(frontendDir, "openapi.json");
run(python, ["scripts/export_openapi.py", schemaFile], backendDir);

const openapiCli = join(
  frontendDir,
  "node_modules",
  "openapi-typescript",
  "bin",
  "cli.js",
);
run(
  process.execPath,
  [openapiCli, schemaFile, "-o", join(frontendDir, "src", "api", "schema.d.ts")],
  frontendDir,
);
