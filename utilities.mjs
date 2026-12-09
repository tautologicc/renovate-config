import { execFile as execFileCallback } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

/**
 * Join paths against this file's directory. The presets and test files sit
 * beside it, so that directory is the repository root.
 */
export const here = (...paths) => join(import.meta.dirname, ...paths);

/** Run a command with the repository root as its working directory. */
export const runHere = (command, ...args) => execFile(command, args, { cwd: here() });

/** List a directory, from path segments relative to the repository root. */
export const listHere = (...paths) => readdir(here(...paths));

/** Read a file, from path segments relative to the repository root. */
export const readHere = (...paths) => readFile(here(...paths), "utf8");

/** Read and parse a JSON file, from path segments relative to the repository root. */
export const jsonHere = async (...paths) => JSON.parse(await readHere(...paths));
