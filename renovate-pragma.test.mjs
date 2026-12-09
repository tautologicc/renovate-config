import { suite, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { jsonHere } from "./utilities.mjs";

let RE2;
try {
  ({ default: RE2 } = await import("re2"));
  new RE2(".*").exec("test");
} catch {
  RE2 = undefined;
}

const MANAGER = (await jsonHere("renovate-pragma.json")).customManagers.find(
  (entry) => entry.customType === "regex",
);

/** Renovate's engine, with the same `RegExp` fallback as lib/util/regex.ts. */
const DEFAULT_ENGINE = RE2 ?? RegExp;

/**
 * Compile one `matchStrings` entry as Renovate does: `regEx(source, "g")` and
 * no other flag, so a pattern that needed `m` or `i` would never match in
 * production. The engine is a parameter only so the parity test can replay the
 * same strings through ECMAScript.
 */
function compile(source, Engine = DEFAULT_ENGINE) {
  return new Engine(source, "g");
}

/**
 * Every match of every `matchStrings` entry, in order — the same set Renovate's
 * `handleAny()` collects for a file. Always an array, so callers index it rather
 * than switch on the return shape.
 */
function extract(text, Engine = DEFAULT_ENGINE) {
  const found = [];
  for (const source of MANAGER.matchStrings) {
    for (const { groups } of text.matchAll(compile(source, Engine))) {
      for (const field of Object.keys(groups)) {
        if (groups[field] === undefined) {
          delete groups[field];
        }
      }
      // The engine returns a null-prototype object; deepStrictEqual compares prototypes.
      Object.setPrototypeOf(groups, Object.prototype);
      found.push(groups);
    }
  }
  return found;
}

const MARKERS = [
  { label: "Bash comment", open: "# " },
  { label: "C++ single-line comment", open: "// " },
  { label: "C block comment", open: "/* ", close: " */" },
  { label: "Haskell block comment", open: "{- ", close: " -}" },
  { label: "XML comment", open: "<!-- ", close: " -->" },
  { label: "Lua comment", open: "-- " },
  { label: "INI comment", open: "; " },
  { label: "TeX comment", open: "% " },
  { label: "batch label comment", open: ":: " },
  { label: "batch REM comment", open: "REM " },
  { label: "VB.NET comment", open: "' " },
];

const DEFAULT_MARKER = MARKERS[0];
const DEFAULT_ATTRIBUTES = "datasource=npm depName=foo";
const DEFAULT_ASSIGNMENT = "FOO_VERSION = 1.2.3";
const DEFAULT_EXPECTED = {
  datasource: "npm",
  depName: "foo",
  currentValue: "1.2.3",
};
const { depName: _named, ...DEFAULT_EXPECTED_WITHOUT_DEPNAME } = DEFAULT_EXPECTED;

const mark = (text, { open, close = "" }) => `${open}${text}${close}`;

function render({
  marker = DEFAULT_MARKER,
  attributes = DEFAULT_ATTRIBUTES,
  assignment = DEFAULT_ASSIGNMENT,
} = {}) {
  // The pragma owns its line; the declaration it governs follows it.
  return `${mark(`renovate: ${attributes}`, marker)}\n${assignment}`;
}

function caseFor(label, overrides, expected) {
  return { name: label, text: render(overrides), expected };
}

const ATTRIBUTES = [
  {
    label: "datasource alone",
    attributes: "datasource=npm",
    expected: DEFAULT_EXPECTED_WITHOUT_DEPNAME,
  },
  {
    label: "depName",
    attributes: DEFAULT_ATTRIBUTES,
    expected: DEFAULT_EXPECTED,
  },
  {
    label: "versioning after depName",
    attributes: "datasource=npm depName=foo versioning=semver",
    expected: { ...DEFAULT_EXPECTED, versioning: "semver" },
  },
  {
    label: "registryUrl",
    attributes: "datasource=npm depName=foo registryUrl=https://registry.example.com",
    expected: {
      ...DEFAULT_EXPECTED,
      registryUrl: "https://registry.example.com",
    },
  },
  {
    label: "extractVersion",
    attributes: "datasource=npm depName=foo extractVersion=^v(?<version>.+)$",
    expected: { ...DEFAULT_EXPECTED, extractVersion: "^v(?<version>.+)$" },
  },
  {
    label: "quoted depName",
    attributes: "datasource=npm depName=\"foo\"",
    expected: DEFAULT_EXPECTED,
  },
  {
    label: "unrecognised attribute",
    attributes: "datasource=npm depName=foo someFutureOption=1",
    expected: DEFAULT_EXPECTED,
  },
];

const ASSIGNMENT_AXES = {
  prefix: {
    label: "assignment prefix",
    levels: [
      { label: "bare name", value: "" },
      { label: "set command", value: "set " },
      { label: "export command", value: "export " },
      { label: "let binding", value: "let " },
    ],
  },
  name: {
    label: "variable name",
    levels: [
      { label: "upper-case name", value: "FOO_VERSION" },
      { label: "lower-case name", value: "foo_version" },
      { label: "camelCase name", value: "fooVersion" },
      { label: "PascalCase name", value: "FooVersion" },
      { label: "mixed-case `DEFAULT` name", value: "FOO_Default" },
      { label: "upper-case `DEFAULT` name", value: "FOO_DEFAULT" },
      { label: "lower-case `default` name", value: "foo_default" },
      { label: "bare `DEFAULT` name", value: "DEFAULT" },
    ],
  },
  separator: {
    label: "separator",
    levels: [
      { label: "space separator", value: " " },
      { label: "equals separator", value: " = " },
      { label: "equals separator without spaces", value: "=" },
      { label: "colon separator", value: ": " },
      { label: "colon-equals separator", value: " := " },
    ],
  },
  quoting: {
    label: "quoting",
    levels: [
      ...["value", "assignment"].flatMap((scope) => [
        { label: `single-quoted ${scope}`, scope, value: "'" },
        { label: `double-quoted ${scope}`, scope, value: "\"" },
        { label: `backtick-quoted ${scope}`, scope, value: "`" },
      ]),
      { label: "unquoted value", scope: "value", value: "" },
    ],
  },
  versionPrefix: {
    label: "version prefix",
    levels: [
      { label: "unprefixed version", value: "" },
      { label: "v-prefixed version", value: "v" },
    ],
  },
  version: {
    label: "version",
    levels: [
      { label: "release version", value: "1.2.3" },
      { label: "prerelease", value: "1.2.3-rc.1" },
      { label: "build metadata", value: "1.2.3+build.5" },
    ],
  },
};

/** Every pair of level values from two different axes: [axisKey, level, axisKey, level]. */
function levelPairs(axes) {
  const pairs = [];
  const entries = Object.entries(axes);
  for (const [a, [aKey, axisA]] of entries.entries()) {
    for (const [bKey, axisB] of entries.slice(a + 1)) {
      for (const i of axisA.levels.keys()) {
        for (const j of axisB.levels.keys()) {
          pairs.push([aKey, i, bKey, j]);
        }
      }
    }
  }
  return pairs;
}

/** Order the axes, so a pair keys the same however the caller names them. */
const pairKey = (a, i, b, j) => a < b ? `${a}:${i}|${b}:${j}` : `${b}:${j}|${a}:${i}`;

/** The pairs a filled row satisfies — one per pair of its axes. */
function rowPairs(row) {
  const keys = Object.keys(row);
  const pairs = [];
  for (const [index, a] of keys.entries()) {
    for (const b of keys.slice(index + 1)) {
      pairs.push(pairKey(a, row[a], b, row[b]));
    }
  }
  return pairs;
}

/**
 * A greedy pairwise covering array: every pair of levels from two different
 * axes appears in at least one row. The full cross-product is 1890 rows, and
 * most of them re-verify a construct that no other axis can affect — the pairs
 * are where the interactions live. New levels keep coverage without new cases
 * being written by hand.
 */
function pairwiseRows(axes) {
  const pairs = levelPairs(axes);
  const uncovered = new Set(pairs.map(([a, i, b, j]) => pairKey(a, i, b, j)));
  const rows = [];

  while (uncovered.size > 0) {
    const seed = pairs.find(([a, i, b, j]) => uncovered.has(pairKey(a, i, b, j)));
    const row = Object.fromEntries(
      Object.keys(axes).map((key) => [key, undefined]),
    );
    row[seed[0]] = seed[1];
    row[seed[2]] = seed[3];

    for (const [axis, { levels }] of Object.entries(axes)) {
      if (row[axis] !== undefined) {
        continue;
      }
      let best = 0;
      let bestGain = -1;
      for (const level of levels.keys()) {
        let gain = 0;
        for (const other of Object.keys(axes)) {
          if (other === axis || row[other] === undefined) {
            continue;
          }
          if (uncovered.has(pairKey(axis, level, other, row[other]))) {
            gain += 1;
          }
        }
        if (gain > bestGain) {
          bestGain = gain;
          best = level;
        }
      }
      row[axis] = best;
    }

    for (const key of rowPairs(row)) {
      uncovered.delete(key);
    }
    rows.push(row);
  }

  return rows;
}

/** Rows as level indices, kept so the coverage check can re-derive the pairs. */
const ASSIGNMENT_MATRIX = pairwiseRows(ASSIGNMENT_AXES);

const ASSIGNMENT_SYNTAXES = ASSIGNMENT_MATRIX.map((row) => {
  const part = Object.fromEntries(
    Object.entries(ASSIGNMENT_AXES).map(([key, axis]) => [
      key,
      axis.levels[row[key]],
    ]),
  );
  const currentValue = `${part.versionPrefix.value}${part.version.value}`;
  const quoted = part.quoting.scope === "assignment"
    ? `${part.quoting.value}${part.name.value}${part.separator.value}${currentValue}${part.quoting.value}`
    : `${part.name.value}${part.separator.value}${part.quoting.value}${currentValue}${part.quoting.value}`;
  return {
    label: Object.values(part)
      .map((level) => level.label)
      .join(" / "),
    assignment: `${part.prefix.value}${quoted}`,
    expected: { ...DEFAULT_EXPECTED, currentValue },
  };
});

/**
 * The pragma is the opt-in, so any command prefix before the name is tolerated
 * rather than filtered against a keyword list. These cases pin that tolerance:
 * a future tightening breaks them instead of silently dropping updates.
 */
const TOLERATED_PREFIXES = [
  {
    label: "arbitrary command prefix",
    assignment: "echo FOO_VERSION=1.2.3",
    expected: DEFAULT_EXPECTED,
  },
  {
    label: "wrapper with flags",
    assignment: "mise exec -- FOO_VERSION=1.2.3",
    expected: DEFAULT_EXPECTED,
  },
  {
    label: "quoted assignment behind a command",
    assignment: "echo \"FOO_VERSION = 1.2.3\"",
    expected: DEFAULT_EXPECTED,
  },
  {
    label: "set command in a batch file",
    assignment: "set FOO_VERSION=1.2.3",
    expected: DEFAULT_EXPECTED,
  },
];

const ASSIGNMENTS = [...ASSIGNMENT_SYNTAXES, ...TOLERATED_PREFIXES];

const POSITIVE_MATCHES = [
  ...MARKERS.map((marker) => caseFor(marker.label, { marker }, DEFAULT_EXPECTED)),
  ...ATTRIBUTES.map(({ label, attributes, expected }) => caseFor(label, { attributes }, expected)),
  ...ASSIGNMENTS.map(({ label, assignment, expected }) => caseFor(label, { assignment }, expected)),
  // The attribute block is order-fixed, so a known attribute that appears out of
  // order is swallowed by the catch-all and never captured. Renovate then
  // discards the dependency (logger.trace only), so the pragma quietly does
  // nothing. Pinned here so a future relaxation of the block is visible.
  caseFor(
    "depName after versioning",
    { attributes: "datasource=npm versioning=semver depName=foo" },
    { ...DEFAULT_EXPECTED_WITHOUT_DEPNAME, versioning: "semver" },
  ),
  {
    name: "block after unrelated leading content",
    text: "#!/usr/bin/env bash\nset -euo pipefail\n\n# renovate: datasource=npm depName=foo\nX_VERSION=1.2.3",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "version in a JavaScript template literal",
    text: "# renovate: datasource=npm depName=foo\nconst FOO_VERSION = `1.2.3`;",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "declaration surrounded by unrelated text",
    text: "# renovate: datasource=npm depName=foo\n    set /a X=1 && export FOO_VERSION=1.2.3 || true",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "commented-out declaration",
    text: "# renovate: datasource=npm depName=foo\n# FOO_VERSION = 1.2.3",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "block-commented declaration",
    text: "/* renovate: datasource=npm depName=foo */\n/* FOO_VERSION = 1.2.3 */",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "REM pragma with a REM declaration",
    text: "REM renovate: datasource=npm depName=foo\nREM FOO_VERSION = 1.2.3",
    expected: DEFAULT_EXPECTED,
  },
  {
    name: "batch-label pragma with batch-label declaration",
    text: ":: renovate: datasource=npm depName=foo\n:: FOO_VERSION = 1.2.3",
    expected: DEFAULT_EXPECTED,
  },
];

const NEGATIVE_MATCHES = [
  caseFor("empty datasource", { attributes: "datasource=" }),
  caseFor("pragma without datasource", { attributes: "depName=foo" }),
  caseFor("non-numeric value", { assignment: "FOO_VERSION = latest" }),
  caseFor("append rather than assignment", {
    assignment: "FOO_VERSION += 1.2.3",
  }),
  caseFor("name that merely contains the suffix", {
    assignment: "FooVersions = 1.2.3",
  }),
  caseFor("suffix followed by more name characters", {
    assignment: "FooVersion2 = 1.2.3",
  }),
  caseFor("`DEFAULT` name that merely contains the suffix", {
    assignment: "FOO_DEFAULTS = 1.2.3",
  }),
  {
    name: "pragma trailing declaration",
    text: "FOO_VERSION=1.2.3 # renovate: datasource=npm depName=foo",
  },
  {
    name: "quoted declaration with trailing pragma",
    text: "export \"FOO_VERSION=1.2.3\" # renovate: datasource=npm depName=foo",
  },
  {
    name: "shadowed declaration with trailing pragma",
    text: "echo \"FOO_VERSION = 1.2.3\" # renovate: datasource=npm depName=foo",
  },
  {
    name: "value two lines below pragma",
    text: "# renovate: datasource=npm depName=foo\n# nothing here\n# VERSION = 1.2.3",
  },
  {
    name: "pragma that is not at line start",
    text: "echo hi # renovate: datasource=npm depName=foo\nFOO_VERSION = 1.2.3",
  },
  {
    name: "pragma after command",
    text: "echo \"# renovate: datasource=npm depName=foo\"\nFOO_VERSION = 1.2.3",
  },
  {
    name: "capitalised pragma keyword",
    text: "# Renovate: datasource=npm depName=foo\nFOO_VERSION = 1.2.3",
  },
  {
    name: "upper-case pragma keyword",
    text: "# RENOVATE: datasource=npm depName=foo\nFOO_VERSION = 1.2.3",
  },
  {
    name: "mixed-case pragma keyword",
    text: "# reNovate: datasource=npm depName=foo\nFOO_VERSION = 1.2.3",
  },
  {
    name: "HTML comment opened with single dash",
    text: "<!- renovate: datasource=npm depName=foo\nFOO_VERSION = 1.2.3",
  },
  {
    name: "pragma inside string",
    text: "\"# renovate: datasource=npm depName=foo\"\nFOO_VERSION = 1.2.3",
  },
  {
    name: "commented-out assignment",
    text: "# FOO_VERSION = 1.2.3 # renovate: datasource=npm depName=foo",
  },
  {
    name: "pragma in the same comment as value",
    text: "# GO_VERSION=1.23.4 # renovate: datasource=github-tags depName=golang/go versioning=semver",
  },
];

const MULTI_BLOCK = [
  "# renovate: datasource=npm depName=express",
  "EXPRESS_VERSION = \"4.18.2\"",
  "",
  "# renovate: datasource=github-tags depName=nodejs/node versioning=semver",
  "NODE_VERSION = 22.11.0",
  "",
  "# renovate: datasource=github-tags depName=golang/go versioning=semver",
  "GO_VERSION=1.23.4",
  "",
].join("\n");

suite(`renovate pragma custom manager`, () => {
  suite("manager definition", () => {
    test("declares a regex custom manager", (t) => {
      t.assert.strictEqual(
        MANAGER.customType,
        "regex",
        "the manager must be a regex custom manager",
      );
    });

    test("uses the current config keys", (t) => {
      t.assert.ok(
        !("type" in MANAGER),
        "the manager must declare `customType`, not the legacy `type` key",
      );
      t.assert.ok(
        !("fileMatch" in MANAGER),
        "the manager must declare `managerFilePatterns`, not the legacy `fileMatch` key",
      );
      t.assert.deepStrictEqual(
        MANAGER.managerFilePatterns,
        ["/.*/"],
        "the manager must apply to every repository file",
      );
    });

    test("applies to every repository file", (t) => {
      const [pattern] = MANAGER.managerFilePatterns;
      const filePattern = new RegExp(pattern.slice(1, -1));
      const paths = [
        "Makefile",
        "flake.nix",
        "src/deep/dir/versions.env",
        ".github/workflows/ci.yml",
      ];
      for (const path of paths) {
        t.assert.ok(
          filePattern.test(path),
          `the manager must manage \`${path}\``,
        );
      }
    });

    test("falls back to semver-coerced versioning", (t) => {
      t.assert.strictEqual(
        MANAGER.versioningTemplate,
        "{{#if versioning}}{{versioning}}{{else}}semver-coerced{{/if}}",
        "the manager must fall back to semver-coerced versioning",
      );
    });

    test("compiles in every engine Renovate may use", (t) => {
      for (const source of MANAGER.matchStrings) {
        t.assert.doesNotMatch(
          source,
          /\(\?[a-z]+:/,
          "patterns must not use inline flag groups, which throw in the ECMAScript fallback",
        );
        t.assert.doesNotMatch(
          source,
          /\(\?<[=!]|\(\?<?[=!]/,
          "patterns must not use lookarounds, which RE2 does not support",
        );
        if (RE2) {
          t.assert.doesNotThrow(
            () => compile(source, RE2),
            "each pattern must compile in RE2, Renovate's engine",
          );
        }
        t.assert.doesNotThrow(
          () => compile(source, RegExp),
          "each pattern must compile in ECMAScript RegExp, Renovate's fallback engine",
        );
      }
    });

    test("does not rely on the `m` flag", (t) => {
      // A block that starts after column 0 proves the line-start anchor works
      // without `m`; the trailing rows prove the same for the second pattern.
      const later = "x\n\n# renovate: datasource=npm\nFOO_VERSION = 1.2.3";
      t.assert.deepStrictEqual(
        extract(later),
        [DEFAULT_EXPECTED_WITHOUT_DEPNAME],
        "a block below the first line must still be recognised",
      );
    });

    test("the marker table is well formed", (t) => {
      for (const marker of MARKERS) {
        t.assert.match(
          marker.open,
          /^[^ ]/,
          `${marker.label}: the opening marker must not start with a space`,
        );
        t.assert.match(
          marker.open,
          /[^ ] $/,
          `${marker.label}: the opening marker must end with one space`,
        );
        if (marker.close) {
          t.assert.match(
            marker.close,
            /^ [^ ]/,
            `${marker.label}: the closing marker must start with one space`,
          );
          t.assert.match(
            marker.close,
            /[^ ]$/,
            `${marker.label}: the closing marker must not end with a space`,
          );
        }
      }
    });
  });

  test("the assignment matrix covers every pair of levels", (t) => {
    const pairs = levelPairs(ASSIGNMENT_AXES);
    const covered = new Set(ASSIGNMENT_MATRIX.flatMap(rowPairs));
    const missing = pairs
      .filter(([a, i, b, j]) => !covered.has(pairKey(a, i, b, j)))
      .map(
        ([a, i, b, j]) => `${ASSIGNMENT_AXES[a].label} ${i} with ${ASSIGNMENT_AXES[b].label} ${j}`,
      );
    const product = Object.values(ASSIGNMENT_AXES).reduce(
      (total, axis) => total * axis.levels.length,
      1,
    );

    t.diagnostic(
      `${ASSIGNMENT_MATRIX.length} rows cover ${pairs.length} pairs, against ${product} in the full product`,
    );
    t.assert.deepStrictEqual(
      missing,
      [],
      "every pair of level values must appear in some row",
    );
  });

  test("extracts", async (t) => {
    t.plan(POSITIVE_MATCHES.length);
    for (const { name, text, expected } of POSITIVE_MATCHES) {
      await t.test(name, (t) => {
        const [groups] = extract(text);
        t.assert.ok(groups, "the pragma must be recognised");
        t.assert.deepStrictEqual(
          groups,
          expected,
          "the captured groups must match every field of the case",
        );
      });
    }
  });

  test("ignores", async (t) => {
    t.plan(NEGATIVE_MATCHES.length);
    for (const { name, text } of NEGATIVE_MATCHES) {
      await t.test(name, (t) => {
        t.assert.deepStrictEqual(extract(text), [], "the text must not match");
      });
    }
  });

  test("extracts every block of a multi-block file", async (t) => {
    const matches = extract(MULTI_BLOCK);
    t.diagnostic(`found ${matches.length} dependencies`);

    await t.test("extracts each dependency once", (t) => {
      t.assert.deepStrictEqual(
        matches,
        [
          { datasource: "npm", depName: "express", currentValue: "4.18.2" },
          {
            datasource: "github-tags",
            depName: "nodejs/node",
            versioning: "semver",
            currentValue: "22.11.0",
          },
          {
            datasource: "github-tags",
            depName: "golang/go",
            versioning: "semver",
            currentValue: "1.23.4",
          },
        ],
        "every block must be extracted in file order, each with its own version",
      );
    });
  });

  test("is repeatable", (t) => {
    const first = extract(MULTI_BLOCK);
    const second = extract(MULTI_BLOCK);
    t.assert.deepStrictEqual(
      second,
      first,
      "matches must not depend on prior regex state",
    );
  });

  test(
    "agrees with the ECMAScript engine on every case",
    {
      skip: RE2 === undefined
        && "re2 is unavailable, so there is no second engine to compare against",
    },
    (t) => {
      const disagreements = [...POSITIVE_MATCHES, ...NEGATIVE_MATCHES]
        .filter(({ text }) => {
          const fromECMA = extract(text, RegExp);
          const fromRE2 = extract(text, RE2);
          return !isDeepStrictEqual(fromECMA, fromRE2);
        })
        .map(({ name }) => name);
      t.assert.deepStrictEqual(
        disagreements,
        [],
        "both engines must capture identical groups",
      );
    },
  );
});
