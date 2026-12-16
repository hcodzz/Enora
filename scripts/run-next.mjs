import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");
const subcommand = process.argv[2] ?? "dev";
const extraArgs = process.argv.slice(3);

const env = { ...process.env };
const args = [nextBin, subcommand, ...extraArgs];

if (process.platform === "win32") {
  // Windows Application Control may block native @next/swc-win32-x64-msvc.node;
  // use the installed WASM SWC bindings + webpack locally (Vercel uses native Linux SWC).
  const wasmDir = path.dirname(require.resolve("@next/swc-wasm-nodejs/package.json"));
  env.NEXT_TEST_WASM_DIR = wasmDir;
  if ((subcommand === "dev" || subcommand === "build") && !extraArgs.includes("--webpack")) {
    args.push("--webpack");
  }
}

const child = spawn(process.execPath, args, { stdio: "inherit", env });
child.on("exit", (code) => process.exit(code ?? 0));
