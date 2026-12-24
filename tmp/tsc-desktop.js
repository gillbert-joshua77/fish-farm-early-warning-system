var { spawn } = require("child_process");
var maxOld = "8192";
var args = ["npx", "tsc", "--noEmit", "-p", "apps/desktop/tsconfig.json"];
var child = spawn("node", ["--max-old-space-size=" + maxOld, "node_modules/cross-env/dist/index.js", "NODE_OPTIONS=--max-old-space-size=" + maxOld, "npx", "tsc", "--noEmit", "-p", "apps/desktop/tsconfig.json"], {
  cwd: "C:/Users/User/Desktop/College/TechExpo 2027",
  stdio: ["ignore", "pipe", "pipe"],
  shell: true
});
var out = [];
child.stdout.on("data", function(d){ out.push(String(d)); });
child.stderr.on("data", function(d){ out.push(String(d)); });
child.on("close", function(code){
  console.log(out.join("\n"));
  console.log("tsc_exit=" + code);
});
