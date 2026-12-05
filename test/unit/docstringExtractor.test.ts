import * as assert from 'assert';
import {
	extractDocstringAtDefinition,
	extractDocstringAtPosition,
} from '../../src/python/docstringExtractor.js';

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

	test('extracts docstring when cursor is directly inside it', () => {
		const src = [
			'def f(x):',
			'    r"""',
			'    Compute $x^2$.',
			'    """',
			'    y = "not a docstring $a$"',
			'    return x',
		].join('\n');

		const inside = extractDocstringAtPosition(src, 2, 12);
		assert.ok(inside);
		assert.strictEqual(inside.text, 'Compute $x^2$.');

		const notDoc = extractDocstringAtPosition(src, 4, 15);
		assert.strictEqual(notDoc, undefined);
	});
});
