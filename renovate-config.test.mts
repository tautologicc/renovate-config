import assert from "node:assert/strict";
import { before, suite, test, type TestContext } from "node:test";
import defaultPreset from "./default.json" with { type: "json" };
import repoConfig from "./renovate.json" with { type: "json" };
import { here, is } from "./testkit.mts";

const SCHEMA_URL = "https://docs.renovatebot.com/renovate-schema.json";
const DEFAULT_PRESET = "github>tautologicc/renovate-config";

function hasRenovateSchema(config: unknown): boolean {
  return is.record(config) && config.$schema === SCHEMA_URL;
}

async function isRenovateConfig(file: string): Promise<boolean> {
  return file.endsWith(".json") && hasRenovateSchema(await here.json(file));
}

suite("renovate config", () => {
  let renovateConfigFiles: string[];

  before(async () => {
    const files = await here.list();
    const isConfig = await Promise.all(files.map(isRenovateConfig));
    renovateConfigFiles = files.filter((_, index) => isConfig[index]);
  });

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
    const renovateManifest: unknown = await here.json("node_modules", "renovate", "package.json");
    assert(is.record(renovateManifest));
    assert(is.record(renovateManifest.bin));
    assert(typeof renovateManifest.bin["renovate-config-validator"] === "string");
    const renovateConfigValidatorPath = here(
      "node_modules",
      "renovate",
      renovateManifest.bin["renovate-config-validator"],
    );
    try {
      // `--no-global` reads them as repository config, the mode a consumer loads
      // them in, and the one that rejects options reserved for self-hosted config.
      await here.exec(
        process.execPath,
        [
          renovateConfigValidatorPath,
          "--no-global",
          "--strict",
          ...renovateConfigFiles,
        ],
        { signal: t.signal },
      );
    } catch (error) {
      const errorMessage = is.record(error) && typeof error.stdout === "string" && typeof error.stderr === "string"
        ? `${error.stdout}${error.stderr}`
        : error instanceof Error
        ? error.message
        : String(error);
      t.assert.fail(`renovate-config-validator must accept every preset:\n${errorMessage}`);
    }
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
