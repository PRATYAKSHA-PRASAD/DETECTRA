"""Parse a bounded snapshot from stdin. Never import or evaluate a target."""

import ast
import json
import re
import sys


def is_int(annotation):
    return isinstance(annotation, ast.Name) and annotation.id == "int"


def supported(node):
    if not isinstance(node, ast.FunctionDef) or node.name.startswith("_"):
        return False
    args = node.args
    return (
        not node.decorator_list
        and not args.posonlyargs
        and not args.kwonlyargs
        and not args.defaults
        and not args.vararg
        and not args.kwarg
        and len(args.args) == 1
        and is_int(args.args[0].annotation)
        and is_int(node.returns)
        and ast.get_docstring(node)
        and not any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in ast.walk(node))
    )


def examples(doc):
    results = {}
    for line in doc.splitlines():
        match = re.fullmatch(r"\s*(-?[0-9]{1,15})\s*->\s*(-?[0-9]{1,15}|ValueError)\s*", line)
        if match:
            value, result = match.groups()
            expected = result if result == "ValueError" else int(result)
            if results.setdefault(int(value), expected) != expected:
                raise ValueError("Conflicting expectations")
    return [{"input": key, "expected": value} for key, value in results.items()]


def discover(files):
    targets = []
    for file in files:
        tree = ast.parse(file["source"], filename=file["path"])
        for node in tree.body:
            if not supported(node):
                continue
            doc = ast.get_docstring(node)
            targets.append({
                "id": f'{file["path"]}:{node.lineno}:{node.name}',
                "argument": node.args.args[0].arg,
                "contract": doc.split("Examples:", 1)[0].strip()[:1000],
                "examples": examples(doc),
            })
    return targets


if __name__ == "__main__":
    json.dump(discover(json.load(sys.stdin)), sys.stdout)
