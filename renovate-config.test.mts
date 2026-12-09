import { execFile as execFileCallback } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { suite, test, type TestContext } from "node:test";
import { promisify } from "node:util";
import defaultPreset from "./default.json" with { type: "json" };
import renovateManifest from "./node_modules/renovate/package.json" with { type: "json" };
import repoConfig from "./renovate.json" with { type: "json" };

const execFile = promisify(execFileCallback);

const SCHEMA_URL = "https://docs.renovatebot.com/renovate-schema.json";
const DEFAULT_PRESET = "github>tautologicc/renovate-config";

const renovateConfigFiles = (
  await Promise.all(
    (await readdir(import.meta.dirname, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map(async (entry) => {
        const contents = await readFile(join(import.meta.dirname, entry.name), "utf8");
        return contents.startsWith(`{\n  "$schema": "${SCHEMA_URL}"`) ? entry.name : undefined;
      }),
  )
).filter((file) => file !== undefined);

suite("renovate config", () => {
  test("the default preset composes exactly the presets this repository ships", async (t: TestContext) => {
    const composedPresetFiles = defaultPreset.extends
      .filter((preset) => preset.startsWith(`${DEFAULT_PRESET}:`))
      .map((preset) => `${preset.slice(DEFAULT_PRESET.length + 1)}.json`);

    await t.test("every referenced preset exists", (t: TestContext) => {
      const missing = composedPresetFiles.filter(
        (file) => !renovateConfigFiles.includes(file),
      );
      t.assert.deepStrictEqual(
        missing,
        [],
        "every referenced preset must exist in the repository",
      );
    });

    await t.test("no preset is left unreferenced", (t: TestContext) => {
      const unreferenced = renovateConfigFiles.filter(
        (file) => !composedPresetFiles.includes(file),
      );
      t.assert.deepStrictEqual(
        unreferenced,
        ["default.json", "renovate.json"],
        "a preset must be composed by the default preset, or be deleted",
      );
    });
  });

  test("every preset validates as repository config", async (t: TestContext) => {
    const renovateConfigValidatorPath = join(
      import.meta.dirname,
      "node_modules",
      "renovate",
      renovateManifest.bin["renovate-config-validator"],
    );
    // `--no-global` reads them as repository config, the mode a consumer loads
    // them in, and the one that rejects options reserved for self-hosted config.
    await t.assert.doesNotReject(
      execFile(
        process.execPath,
        [renovateConfigValidatorPath, "--no-global", "--strict", ...renovateConfigFiles],
        { cwd: import.meta.dirname, signal: t.signal },
      ),
      "renovate-config-validator must accept every preset",
    );
  });
});

suite("renovate config extends", () => {
  test("the repository config adopts the preset this repository publishes", (t: TestContext) => {
    t.assert.deepStrictEqual(
      repoConfig.extends,
      [DEFAULT_PRESET],
      "this repository must run the config it publishes, or the last test is fiction",
    );
  });

  test("the default preset extends its presets in order", (t: TestContext) => {
    t.assert.deepStrictEqual(
      defaultPreset.extends,
      [...defaultPreset.extends].sort(),
      "extends must stay sorted so the composition reads top to bottom",
    );
  });
});
