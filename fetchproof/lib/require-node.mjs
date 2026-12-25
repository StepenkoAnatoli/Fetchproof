// require-node.mjs - the first module every command loads, so that a Node too old to run the kit is told which one it needs.
//
// On Node 18 every command ended in "SyntaxError: Invalid regular expression flags": Node reads every module a command
// imports before it runs the first of them (Fable's review, 2026-12-24, F-105). So this one can speak only while no module
// of the kit is written in syntax such a Node lacks, or imports by name what its builtins lack: runtime.test holds the two
// that were there. Before Node 16 the kit's syntax itself (`??=`) still ends the command. Exit 3, as `requireRuntime`
// (runtime.mjs) exits for what a command needs.

import { nodeCannotRun, hostLacks } from './node-floor.mjs';

const old = nodeCannotRun();
if (old) {
  process.stderr.write(hostLacks([['node', old]]));
  process.exit(3);
}
