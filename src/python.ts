import { failure } from "./contracts.ts";
import {
	classifyException,
	dockerExecutor,
	imageId,
	parseOutcome,
	serialize,
} from "./docker.ts";
import type { LanguageAdapter } from "./language.ts";
import type { Reduction } from "./reduce.ts";
import { discover, snapshot } from "./repository.ts";

export function regression(name: string, reduction: Reduction) {
	const { reduced, original, verified } = reduction;
	if (!verified || !failure(reduced) || !/^[a-z][a-z0-9_]*$/.test(name))
		throw new Error("Unverified regression");
	const call = `${name}(${reduced.input})`;
	const check =
		reduced.expected === "ValueError"
			? `with self.assertRaises(ValueError):\n            ${call}`
			: `self.assertEqual(${call}, ${reduced.expected})`;
	return `# Reproduce with the isolated Docker command in README.md alongside benchmark.py.\n# ${reduced.verdict}; original input ${original.input}; expected ${reduced.expected}; observed ${JSON.stringify(reduced.actual)}\nimport unittest\nfrom benchmark import ${name}\n\n\nclass Regression(unittest.TestCase):\n    def test_${name}(self):\n        ${check}\n\n\nif __name__ == "__main__":\n    unittest.main()\n`;
}

export const python: LanguageAdapter = {
	language: "python",
	identifies: (path) => path.endsWith(".py"),
	snapshot,
	extract: discover,
	imageId,
	executeIsolated: dockerExecutor,
	serialize,
	parse: parseOutcome,
	classifyException,
	regression(name, reduction) {
		return {
			filename: `test_${name}_${reduction.reduced.input}.py`,
			source: regression(name, reduction),
		};
	},
};

export const nightDepot = {
	adapter: python,
	repo: "examples/night_depot_bench",
	entry: "benchmark.py",
	digest: "fa2a24ed4730f8e65016b961173c12169df09364adb284f3bd642262e90b3e9a",
};
