import * as assert from 'assert';
import { containsMath, scanMathSegments } from '../../src/parser/mathScanner.js';
import type { MathSegment } from '../../src/types.js';

function mathOnly(input: string): MathSegment[] {
	return scanMathSegments(input).filter((s): s is MathSegment => s.type === 'math');
}

suite('mathScanner', () => {
	test('recognizes inline $...$ math', () => {
		const segments = scanMathSegments('Compute $x^2 + y^2$ for vector $v$.');
		const maths = segments.filter((s): s is MathSegment => s.type === 'math');

		assert.strictEqual(maths.length, 2);
		assert.strictEqual(maths[0].latex, 'x^2 + y^2');
		assert.strictEqual(maths[0].display, false);
		assert.strictEqual(maths[0].kind, 'inline-dollar');
		assert.strictEqual(maths[1].latex, 'v');
	});

	test('recognizes inline \\(...\\) math', () => {
		const maths = mathOnly('Where \\(\\alpha > 0\\) is the rate.');

		assert.strictEqual(maths.length, 1);
		assert.strictEqual(maths[0].latex, '\\alpha > 0');
		assert.strictEqual(maths[0].display, false);
		assert.strictEqual(maths[0].kind, 'inline-paren');
	});

	test('recognizes display $$...$$ and \\[...\\] math', () => {
		const input = 'Formula:\n$$\n\\sum_{i=1}^n x_i\n$$\nAnd:\n\\[ \\int_0^1 f(x)\\,dx \\]';
		const maths = mathOnly(input);

		assert.strictEqual(maths.length, 2);
		assert.strictEqual(maths[0].display, true);
		assert.strictEqual(maths[0].kind, 'display-dollar');
		assert.strictEqual(maths[0].latex, '\\sum_{i=1}^n x_i');

		assert.strictEqual(maths[1].display, true);
		assert.strictEqual(maths[1].kind, 'display-bracket');
		assert.strictEqual(maths[1].latex, '\\int_0^1 f(x)\\,dx');
	});

	test('recognizes Sphinx/rST :math:`...` and .. math:: blocks', () => {
		const input = [
			'Compute :math:`\\|x\\|_2` using:',
			'',
			'.. math::',
			'   :label: norm',
			'',
			'   \\|x\\|_2 = \\sqrt{\\sum_{i=1}^n x_i^2}',
			'',
			'Done.'
		].join('\n');

		const maths = mathOnly(input);
		assert.strictEqual(maths.length, 2);
		assert.strictEqual(maths[0].kind, 'inline-rst');
		assert.strictEqual(maths[0].display, false);
		assert.strictEqual(maths[0].latex, '\\|x\\|_2');

		assert.strictEqual(maths[1].kind, 'display-rst');
		assert.strictEqual(maths[1].display, true);
		assert.strictEqual(maths[1].latex, '\\|x\\|_2 = \\sqrt{\\sum_{i=1}^n x_i^2}');
	});

	test('recognizes standalone LaTeX math environments', () => {
		const input = [
			'Matrix:',
			'\\begin{bmatrix}',
			'1 & 0 \\\\',
			'0 & 1',
			'\\end{bmatrix}',
			'and cases:',
			'\\begin{cases} x & x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}'
		].join('\n');

		const maths = mathOnly(input);
		assert.strictEqual(maths.length, 2);
		assert.strictEqual(maths[0].kind, 'display-env');
		assert.strictEqual(maths[0].display, true);
		assert.ok(maths[0].latex.startsWith('\\begin{bmatrix}'));
		assert.strictEqual(maths[1].kind, 'display-env');
		assert.ok(maths[1].latex.includes('\\begin{cases}'));
	});

	test('skips inline code spans, fenced code blocks, and doctests', () => {
		const input = [
			'Inline `$x^2$` should be ignored.',
			'```python',
			'x = "$a + b$"',
			'```',
			'>>> f("$y^2$")',
			'... "$$z$$"',
			'Real math: $a + b$.'
		].join('\n');

		const maths = mathOnly(input);
		assert.strictEqual(maths.length, 1);
		assert.strictEqual(maths[0].latex, 'a + b');
	});

	test('ignores currency values and escaped dollars', () => {
		assert.strictEqual(containsMath('Costs between $10 and $20 per month.'), false);
		assert.strictEqual(containsMath('Price is \\$50 or \\$60.'), false);
		assert.strictEqual(containsMath('Just a lone $ sign.'), false);
		assert.strictEqual(containsMath('Space after $ x$ or before $x $.'), false);
		assert.strictEqual(containsMath('Valid numeric math $1 + 2 = 3$.'), true);
	});

	test('preserves surrounding text losslessly', () => {
		const input = 'Before $x$ middle \\(y\\) after.';
		const segments = scanMathSegments(input);
		const reconstructed = segments.map((s) => (s.type === 'text' ? s.value : s.raw)).join('');
		assert.strictEqual(reconstructed, input);
	});
});
