#!/usr/bin/env node
// The `spiced-dev-tools` command: `spiced-dev-tools <serve|preflight|pack> ...`
// dispatches to each command's handler and exits with its code. The probe
// harness (SK-009) runs every end-to-end probe through this file as built in
// dist/; SK-011 registers it as the package's `bin` and checks it from an
// installed tarball.
import { packCommand, PACK_USAGE } from "./pack/cli.js";
import { preflightCommand, PREFLIGHT_USAGE } from "./preflight/cli.js";
import { serveCommand, SERVE_USAGE } from "./serve/cli.js";
const COMMANDS = {
    serve: (args) => serveCommand(args),
    preflight: (args) => preflightCommand(args),
    pack: (args) => packCommand(args),
};
const USAGE = ["usage:", ...[SERVE_USAGE, PREFLIGHT_USAGE, PACK_USAGE].map((u) => `  ${u.replace(/^usage: /, "")}`)].join("\n");
const [name, ...rest] = process.argv.slice(2);
const command = name !== undefined && Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
if (command === undefined) {
    process.stderr.write(`${name === undefined ? "no command given" : `unknown command ${name}`}\n${USAGE}\n`);
    process.exitCode = 2;
}
else {
    process.exitCode = await command(rest);
}
