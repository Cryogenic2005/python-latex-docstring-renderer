import * as assert from 'assert';
import { extractDocstringAtDefinition } from '../../src/python/docstringExtractor.js';

suite('docstringExtractor', () => {
	test('extracts raw triple-quoted docstring from function definition', () => {
		const src = [
			'def norm(x):',
			'    r"""Compute $\\|x\\|_2$.',
			'',
			'    Args:',
			'        x: Vector \\(\\alpha\\).',
			'    """',
			'    return x',
		].join('\n');

		const doc = extractDocstringAtDefinition(src, 0);
		assert.ok(doc);
		assert.strictEqual(doc.isRaw, true);
		assert.strictEqual(doc.text, 'Compute $\\|x\\|_2$.\n\nArgs:\n    x: Vector \\(\\alpha\\).');
	});

	test('handles multi-line function signature with type annotations', () => {
		const src = [
			'@staticmethod',
			'async def solve(',
			'    a: list[float],',
			'    b: dict[str, int] = {"k": 1},',
			') -> float:',
			'    """Solve $Ax = b$."""',
			'    return 0.0',
		].join('\n');

		const doc = extractDocstringAtDefinition(src, 1);
		assert.ok(doc);
		assert.strictEqual(doc.isRaw, false);
		assert.strictEqual(doc.text, 'Solve $Ax = b$.');

		// Also works if definition line points to decorator
		const fromDecorator = extractDocstringAtDefinition(src, 0);
		assert.ok(fromDecorator);
		assert.strictEqual(fromDecorator.text, 'Solve $Ax = b$.');
	});

	test('extracts class docstring', () => {
		const src = [
			'class Matrix(Base):',
			"    '''Represents $M \\in \\mathbb{R}^{n \\times n}$.'''",
			'    pass',
		].join('\n');

		const doc = extractDocstringAtDefinition(src, 0);
		assert.ok(doc);
		assert.strictEqual(doc.text, 'Represents $M \\in \\mathbb{R}^{n \\times n}$.');
	});

	test('extracts module-level docstring', () => {
		const src = [
			'#!/usr/bin/env python3',
			'# comment',
			'r"""Module for $f(x) = x^2$."""',
			'import math',
		].join('\n');

		const doc = extractDocstringAtDefinition(src, 0);
		assert.ok(doc);
		assert.strictEqual(doc.text, 'Module for $f(x) = x^2$.');
	});

	test('returns undefined when function has no docstring', () => {
		const src = [
			'def add(a, b):',
			'    return a + b',
		].join('\n');

		assert.strictEqual(extractDocstringAtDefinition(src, 0), undefined);
	});

	test('skips multi-line decorators above function definition', () => {
		const src = [
			'@my_decorator(',
			'    arg1=1,',
			'    arg2="hello",',
			')',
			'def compute(x):',
			'    r"""',
			'    $$',
			'    F = ma',
			'    $$',
			'    """',
			'    return x',
		].join('\n');

		const doc = extractDocstringAtDefinition(src, 0);
		assert.ok(doc);
		assert.strictEqual(doc.text, '$$\nF = ma\n$$');
	});

	test('extracts docstring from top of large source file without excessive work', () => {
		const header = 'def small(x):\n    r"""Value $x^2$."""\n    return x\n';
		const padding = 'x = 1\n'.repeat(100_000);
		const src = header + padding;

		const start = performance.now();
		const doc = extractDocstringAtDefinition(src, 0);
		const elapsedMs = performance.now() - start;

		assert.ok(doc);
		assert.strictEqual(doc.text, 'Value $x^2$.');
		assert.ok(elapsedMs < 200, `Expected fast extraction (<200ms), took ${elapsedMs.toFixed(1)}ms`);
	});

	test('returns undefined safely on oversized or unclosed docstring beyond scan window', () => {
		const src = 'def huge():\n    """' + 'a'.repeat(80_000) + '"""\n    pass\n';
		assert.strictEqual(extractDocstringAtDefinition(src, 0), undefined);
	});
});
