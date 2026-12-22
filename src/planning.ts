import type { Target } from "./repository.ts";

const focuses = [
	"invalid-range",
	"rounding",
	"periodicity",
	"zero-crossing",
] as const;
type Focus = (typeof focuses)[number];
export type Analysis = Target & { focus: Focus };

// Keyless policy used by the offline Omega provider. Never guess an oracle.
export function classify(target: Target): Focus {
	if (/minutes|cycle|period/i.test(target.contract)) return "periodicity";
	if (/each|round|ceil|floor/i.test(target.contract)) return "rounding";
	return target.examples.some((example) => example.expected === "ValueError")
		? "invalid-range"
		: "zero-crossing";
}

export function propose(target: Analysis) {
	const edges = target.examples.map((example) => example.input);
	const probes =
		target.focus === "zero-crossing"
			? [-1, 0, 1]
			: edges.flatMap((value) => [value - 1, value + 1]);
	return [...new Set([...probes, -1, 0, 1])].slice(0, 16);
}

function readRows(content: unknown, size: number): unknown[] {
	if (typeof content !== "string") throw new Error("Expected JSON text");
	const rows: unknown = JSON.parse(content);
	if (!Array.isArray(rows) || rows.length !== size)
		throw new Error("Wrong number of targets");
	return rows;
}

export function analysis(targets: Target[], content: unknown): Analysis[] {
	const rows = readRows(content, targets.length);
	return targets.map((target, i) => {
		const focus = focuses.find((value) => value === rows[i]);
		if (!focus) throw new Error("Invalid risk category");
		return { ...target, focus };
	});
}

export function plan(targets: Analysis[], content: unknown) {
	const rows = readRows(content, targets.length);
	return targets.map(({ id, argument, focus, examples }, i) => {
		const probes = rows[i];
		if (
			!Array.isArray(probes) ||
			!probes.length ||
			probes.length > 16 ||
			!probes.every(Number.isSafeInteger)
		) {
			throw new Error("Invalid test inputs");
		}
		const known = new Map(
			examples.map((example) => [example.input, example.expected]),
		);
		const cases = [...new Set<number>([...known.keys(), ...probes])].map(
			(input) => ({
				input,
				expected: known.get(input) ?? null,
				oracle: known.has(input) ? "documented" : "needs-review",
			}),
		);
		return { id, argument, focus, cases };
	});
}
export type Plan = ReturnType<typeof plan>;
