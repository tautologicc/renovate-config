import { execFile as execFileCallback } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

/**
 * Join paths against this file's directory. The presets and test files sit
 * beside it, so that directory is the repository root.
 */
export function here(...paths: string[]): string {
  return join(import.meta.dirname, ...paths);
}

/** How to run a command. */
export interface ExecOptions {
  /** Kills the command when aborted. */
  signal?: AbortSignal;
}

/** Run a command with the repository root as its working directory. */
here.exec = async function exec(
  command: string,
  args: string[] = [],
  options: ExecOptions = {},
): Promise<{ stdout: string; stderr: string }> {
  return await execFile(command, args, { cwd: here(), signal: options.signal });
};

/**
 * List a directory, from path segments relative to the repository root. The
 * names are sorted, because the order `readdir` gives depends on the file system.
 */
here.list = async function list(...paths: string[]): Promise<string[]> {
  return (await readdir(here(...paths))).sort();
};

/** Read a file, from path segments relative to the repository root. */
here.read = async function read(...paths: string[]): Promise<string> {
  return await readFile(here(...paths), "utf8");
};

/** Read and parse a JSON file, from path segments relative to the repository root. */
here.json = async function json(...paths: string[]): Promise<unknown> {
  return JSON.parse(await here.read(...paths));
};

/** Type guards for values whose shape is not known, such as parsed JSON. */
export const is = {
  /** Whether `value` is an object whose properties can be read by name. */
  record(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
  },
};
