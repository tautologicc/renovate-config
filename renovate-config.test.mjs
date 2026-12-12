import { suite, test } from "node:test";
import defaultPreset from "./default.json" with { type: "json" };
import repoConfig from "./renovate.json" with { type: "json" };
import { here, jsonHere, listHere, runHere } from "./utilities.mjs";

const DEFAULT_PRESET_FILE = "default.json";
/** What a consumer writes in `extends` to adopt everything this repository ships. */
const DEFAULT_PRESET_REFERENCE = "github>tautologicc/renovate-config";
const PRESET_PREFIX = `${DEFAULT_PRESET_REFERENCE}:`;
/** This repository's own Renovate config, and so not a preset it publishes. */
const REPO_CONFIG_FILE = "renovate.json";
const SCHEMA_URL = "https://docs.renovatebot.com/renovate-schema.json";

const referencedPresetFiles = defaultPreset.extends
  .filter((source) => source.startsWith(PRESET_PREFIX))
  .map((source) => `${source.slice(PRESET_PREFIX.length)}.json`);

const declaredPresetFiles = (
  await Promise.all(
    (await listHere())
      .filter(
        (file) =>
          file.endsWith(".json")
          && file !== DEFAULT_PRESET_FILE
          && file !== REPO_CONFIG_FILE,
      )
      .map(async (file) => {
        const { $schema } = await jsonHere(file);
        return $schema === SCHEMA_URL ? file : undefined;
      }),
  )
).filter(Boolean);

/**
 * Resolve a package's binary from the installed copy, rather than from PATH.
 * `bin` is either one file name or a map of them.
 */
async function resolveBinary(packageName, binaryName) {
  const { bin } = await jsonHere("node_modules", packageName, "package.json");
  const relFile = typeof bin === "string" ? bin : bin[binaryName];
  const absFile = here("node_modules", packageName, relFile);
  return async (...args) => await runHere(process.execPath, absFile, ...args);
}

const renovateConfigValidator = await resolveBinary(
  "renovate",
  "renovate-config-validator",
);
const dprint = await resolveBinary("dprint");

/**
 * Run a CLI that reports a repository-wide problem, failing with its output so
 * the message names what to fix.
 */
async function assertSucceeds(t, command, args, message) {
  try {
    await command(...args);
  } catch (error) {
    t.assert.fail(`${message}:\n${error.stdout}${error.stderr}`);
  }
}

suite("renovate config", () => {
  test("the default preset composes presets this repository ships", (t) => {
    const missing = referencedPresetFiles.filter(
      (file) => !declaredPresetFiles.includes(file),
    );
    t.assert.deepStrictEqual(
      missing,
      [],
      "every referenced preset must exist in the repository",
    );
  });

  test("no preset is left unreferenced", (t) => {
    const orphans = declaredPresetFiles.filter(
      (file) => !referencedPresetFiles.includes(file),
    );
    t.assert.deepStrictEqual(
      orphans,
      [],
      "a preset must be composed by the default preset, or be deleted",
    );
  });

  test("the repository config adopts the preset this repository publishes", (t) => {
    t.assert.deepStrictEqual(
      repoConfig.extends,
      [DEFAULT_PRESET_REFERENCE],
      "this repository must run the config it publishes, or the last test is fiction",
    );
  });

  test("the default preset extends its presets in order", (t) => {
    t.assert.deepStrictEqual(
      defaultPreset.extends,
      [...defaultPreset.extends].sort(),
      "extends must stay sorted so the composition reads top to bottom",
    );
  });

  test("every preset validates as repository config", async (t) => {
    // `--no-global` reads them as repository config, the mode a consumer loads
    // them in, and the one that rejects options reserved for self-hosted config.
    await assertSucceeds(
      t,
      renovateConfigValidator,
      [
        "--no-global",
        "--strict",
        DEFAULT_PRESET_FILE,
        REPO_CONFIG_FILE,
        ...referencedPresetFiles,
      ],
      "renovate-config-validator must accept every preset",
    );
  });

  test("every file is formatted", async (t) => {
    await assertSucceeds(
      t,
      dprint,
      ["check"],
      "dprint must find every file formatted",
    );
  });
});
