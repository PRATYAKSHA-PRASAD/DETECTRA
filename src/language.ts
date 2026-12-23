import type { Reduction } from "./reduce.ts";

export type Actual =
	| { kind: "value"; value: number }
	| { kind: "exception"; name: string }
	| { kind: "timeout" }
	| { kind: "unsupported" };
export type Execute = (name: string, input: number) => Actual;
export type Target = {
	id: string;
	argument: string;
	contract: string;
	examples: { input: number; expected: number | "ValueError" }[];
};
export type Snapshot = { digest: string; input: string; count: number };

// v1 deliberately supports unary integer contracts only. Compilers, when
// needed, must run in isolation and return an opaque artifact, not a shell command.
export interface LanguageAdapter {
	readonly language: string;
	identifies(path: string): boolean;
	snapshot(directory: string): Snapshot;
	extract(snapshot: string): Target[];
	imageId(): string;
	compileIsolated?(source: string, image: string): string;
	executeIsolated(artifact: string, image: string): Execute;
	serialize(source: string, name: string, input: number): string;
	parse(text: string): Actual;
	classifyException(name: unknown): Actual;
	regression(
		name: string,
		reduction: Reduction,
	): { filename: string; source: string };
}
