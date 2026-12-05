import * as assert from 'assert';
import { MathRenderer } from '../../src/renderer/mathRenderer.js';
import type { RenderStyle } from '../../src/types.js';

const DEFAULT_STYLE: RenderStyle = {
	foregroundColor: '#d4d4d4',
	scale: 1.0,
};

function decodeDataUri(dataUri: string): string {
	const prefix = 'data:image/svg+xml;base64,';
	assert.ok(dataUri.startsWith(prefix), 'Expected SVG base64 data URI');
	return Buffer.from(dataUri.slice(prefix.length), 'base64').toString('utf8');
}

suite('MathRenderer', () => {
	test('renders inline and display math to valid SVG data URIs', () => {
		const renderer = new MathRenderer(16);

		const inlineRes = renderer.render('x^2 + y^2 = z^2', false, DEFAULT_STYLE);
		assert.strictEqual(inlineRes.ok, true);
		if (inlineRes.ok) {
			const svg = decodeDataUri(inlineRes.dataUri);
			assert.ok(svg.startsWith('<svg'));
			assert.ok(svg.includes('#d4d4d4'));
			assert.ok(!svg.includes('currentColor'));
		}

		const displayRes = renderer.render('\\sum_{i=1}^{n} x_i', true, DEFAULT_STYLE);
		assert.strictEqual(displayRes.ok, true);
		if (displayRes.ok) {
			const svg = decodeDataUri(displayRes.dataUri);
			assert.ok(svg.startsWith('<svg'));
		}
	});

	test('renders matrices, aligned equations, and cases environments', () => {
		const renderer = new MathRenderer(16);

		const matrix = renderer.render(
			'\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(matrix.ok, true);

		const aligned = renderer.render(
			'\\begin{aligned} a &= b + c \\\\ d &= e + f \\end{aligned}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(aligned.ok, true);

		const cases = renderer.render(
			'f(x) = \\begin{cases} x & x \\ge 0 \\\\ -x & x < 0 \\end{cases}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(cases.ok, true);
	});

	test('applies background color when provided and keeps transparent otherwise', () => {
		const renderer = new MathRenderer(16);

		const transparent = renderer.render('a + b', false, DEFAULT_STYLE);
		assert.strictEqual(transparent.ok, true);
		if (transparent.ok) {
			const svg = decodeDataUri(transparent.dataUri);
			assert.ok(!svg.includes('<rect width="100%" height="100%"'));
		}

		const withBg = renderer.render('a + b', false, {
			foregroundColor: '#ffffff',
			backgroundColor: '#222222',
			scale: 1.5,
		});
		assert.strictEqual(withBg.ok, true);
		if (withBg.ok) {
			const svg = decodeDataUri(withBg.dataUri);
			assert.ok(svg.includes('<rect width="100%" height="100%" fill="#222222"/>'));
		}
	});

	test('handles malformed LaTeX and undefined macros gracefully', () => {
		const renderer = new MathRenderer(16);

		const unclosed = renderer.render('\\frac{1}{2', false, DEFAULT_STYLE);
		assert.strictEqual(unclosed.ok, false);
		if (!unclosed.ok) {
			assert.strictEqual(unclosed.raw, '\\frac{1}{2');
			assert.ok(unclosed.error.length > 0);
		}

		const unknownMacro = renderer.render('\\definitelyNotAMacro{x}', false, DEFAULT_STYLE);
		assert.strictEqual(unknownMacro.ok, false);
	});

	test('rejects oversized expressions', () => {
		const renderer = new MathRenderer(16);
		const huge = 'x + '.repeat(2000);
		const res = renderer.render(huge, false, DEFAULT_STYLE);
		assert.strictEqual(res.ok, false);
	});

	test('caches identical render requests and respects style changes', () => {
		const renderer = new MathRenderer(16);
		const first = renderer.render('\\alpha + \\beta', false, DEFAULT_STYLE);
		const second = renderer.render('\\alpha + \\beta', false, DEFAULT_STYLE);
		assert.deepStrictEqual(first, second);

		const light = renderer.render('\\alpha + \\beta', false, {
			foregroundColor: '#1e1e1e',
			scale: 1.0,
		});
		assert.strictEqual(light.ok, true);
		assert.notDeepStrictEqual(first, light);
	});
});
