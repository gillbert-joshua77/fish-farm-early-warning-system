import { spawn } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const cmd = "npx";
const args = [
  "tsc",
  "--noEmit",
  "--skipLibCheck",
  "--esModuleInterop",
  "--moduleResolution",
  "node",
  "--target",
  "ES2022",
  "--module",
  "ESNext",
  "--strict",
  resolve(__dirname, "tsc-desktop-lean.ts"),
];

const child = spawn(cmd, args, {
  cwd: "C:/Users/User/Desktop/College/TechExpo 2027",
  stdio: ["ignore", "pipe", "pipe"],
});

let out = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (out += d));
child.on("close", (code) => {
  console.log(out);
  console.log("tsc_exit=" + code);
});
