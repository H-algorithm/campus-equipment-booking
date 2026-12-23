import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const frontendDirectory = resolve(scriptDirectory, "..");
const backendDirectory = resolve(frontendDirectory, "..", "backend");

const pythonCandidates = [
  process.env.BACKEND_PYTHON,
  join(backendDirectory, ".venv", "Scripts", "python.exe"),
  join(backendDirectory, ".venv", "bin", "python"),
  process.platform === "win32" ? "python" : "python3",
].filter(Boolean);
const python = pythonCandidates.find(
  (candidate) =>
    candidate === "python" || candidate === "python3" || existsSync(candidate),
);

if (!python) {
  throw new Error("Python executable not found. Set BACKEND_PYTHON.");
}

const child = spawn(python, ["scripts/e2e_server.py"], {
  cwd: backendDirectory,
  env: { ...process.env, PYTHONUNBUFFERED: "1" },
  stdio: "inherit",
});

function forwardSignal(signal) {
  if (!child.killed) {
    child.kill(signal);
  }
}

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

child.on("error", (error) => {
  console.error(`Unable to start the E2E backend: ${error.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
