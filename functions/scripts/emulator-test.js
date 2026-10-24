// Runs a test command inside `firebase emulators:exec` and makes sure the
// Firestore emulator is gone afterwards. On Windows the emulator's Java process
// often outlives `emulators:exec`: it then holds the port (the next run fails
// with "port taken") and its memory, and a starved emulator can stall a test.
//
// Before starting, the port is freed only if a leftover *test* emulator holds
// it (cloud-firestore-emulator for a demo- project); anything else is left
// alone and the run stops with a message.
//
// Usage: node scripts/emulator-test.js <config.json> <demo-project> "<command>"
/* eslint-disable @typescript-eslint/no-var-requires */
const {execSync, spawnSync} = require("child_process");
const fs = require("fs");
const path = require("path");

const [configFile, project, command] = process.argv.slice(2);
if (!command || !project.startsWith("demo-")) {
  console.error("usage: node scripts/emulator-test.js <config.json> <demo-project> \"<command>\"");
  process.exit(2);
}
const emulatorConfig = JSON.parse(fs.readFileSync(path.resolve(configFile), "utf8")).emulators;
const port = emulatorConfig.firestore.port;
// Start every emulator the config defines (e.g. firestore and storage for the rules tests).
const only = Object.keys(emulatorConfig).filter((k) => emulatorConfig[k] && emulatorConfig[k].port).join(",");
const windows = process.platform === "win32";

/**
 * The process listening on a TCP port, if any.
 * @param {number} p The port.
 * @return {{pid: string, commandLine: string} | null} The listener.
 */
function listener(p) {
  try {
    if (windows) {
      const line = execSync("netstat -ano -p tcp", {encoding: "utf8"}).split(/\r?\n/)
        .find((l) => new RegExp(`:${p}\\s+\\S+\\s+LISTENING\\s+\\d+`).test(l));
      if (!line) return null;
      const pid = line.trim().split(/\s+/).pop();
      const commandLine = execSync(
        `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine"`,
        {encoding: "utf8"}
      ).trim();
      return {pid, commandLine};
    }
    const pid = execSync(`lsof -nP -iTCP:${p} -sTCP:LISTEN -t`, {encoding: "utf8"}).trim().split("\n")[0];
    if (!pid) return null;
    return {pid, commandLine: execSync(`ps -o args= -p ${pid}`, {encoding: "utf8"}).trim()};
  } catch {
    return null;
  }
}

/**
 * Stop the test emulator on the port; refuse to touch anything else.
 * @param {string} when "before" or "after", for the message.
 * @return {boolean} False when the port is held by something that isn't a test emulator.
 */
function freePort(when) {
  const l = listener(port);
  if (!l) return true;
  if (!/cloud-firestore-emulator/.test(l.commandLine) || !/--project_id demo-/.test(l.commandLine)) {
    console.error(`Port ${port} is used by another program (pid ${l.pid}); not stopping it.`);
    return false;
  }
  try {
    execSync(windows ? `taskkill /PID ${l.pid} /T /F` : `kill ${l.pid}`, {stdio: "ignore"});
    console.log(`Stopped ${when === "before" ? "a leftover" : "the"} Firestore test emulator (pid ${l.pid}, port ${port}).`);
  } catch {
    // Already gone.
  }
  return true;
}

if (!freePort("before")) process.exit(1);
const run = spawnSync(
  `firebase emulators:exec --config ${configFile} --only ${only} --project ${project} "${command}"`,
  {stdio: "inherit", shell: true}
);
freePort("after");
process.exit(run.status === null ? 1 : run.status);
