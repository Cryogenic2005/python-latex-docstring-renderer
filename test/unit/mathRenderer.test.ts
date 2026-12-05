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

	test('rejects macro-defining commands and prevents cross-render state poisoning', () => {
		const renderer = new MathRenderer(16);
		const baseline = renderer.render('\\alpha', false, DEFAULT_STYLE);
		assert.strictEqual(baseline.ok, true);

		const disallowed = [
			'\\def\\alpha{HACKED}',
			'\\gdef\\alpha{HACKED}',
			'\\newcommand{\\a}{xxx}\\a',
			'\\renewcommand{\\alpha}{HACKED}',
			'\\DeclarePairedDelimiter\\abs{|}{|}\\abs{x}',
			'\\DeclareMathOperator{\\myop}{op}\\myop',
			'\\mathtoolsset{showonlyrefs=true}x',
		];

		for (const expr of disallowed) {
			const res = renderer.render(expr, false, DEFAULT_STYLE);
			assert.strictEqual(res.ok, false, `Expected disallowed macro to fail: ${expr}`);
		}

		// Subsequent uncached render of \alpha must remain identical to baseline
		renderer.clearCache();
		const after = renderer.render('\\alpha', false, DEFAULT_STYLE);
		assert.deepStrictEqual(after, baseline);
	});

	test('allows LaTeX line break before text matching disallowed macro names', () => {
		const renderer = new MathRenderer(16);
		const res = renderer.render(
			'\\begin{aligned} a &= 1 \\\\ def &= 2 \\end{aligned}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(res.ok, true);
	});

	test('isolates equation label state across uncached renders', () => {
		const renderer = new MathRenderer(16);
		const first = renderer.render(
			'\\begin{equation}\\label{eq1} x = 1 \\end{equation}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(first.ok, true);

		renderer.clearCache();
		const second = renderer.render(
			'\\begin{equation}\\label{eq1} x = 2 \\end{equation}',
			true,
			DEFAULT_STYLE
		);
		assert.strictEqual(second.ok, true);
	});

	test('rejects SVGs with excessive rendered pixel dimensions', () => {
		const renderer = new MathRenderer(16);
		const res = renderer.render('\\rule{99999pt}{99999pt}', true, DEFAULT_STYLE);
		assert.strictEqual(res.ok, false);
	});

	test('sanitizes malicious foreground and background color strings', () => {
		const renderer = new MathRenderer(16);
		const res = renderer.render('x + y', false, {
			foregroundColor: 'red" onload="alert(1)',
			backgroundColor: '#000"/><script>alert(1)</script><rect fill="',
			scale: 1.0,
		});
		assert.strictEqual(res.ok, true);
		if (res.ok) {
			const svg = decodeDataUri(res.dataUri);
			assert.ok(!svg.includes('onload'));
			assert.ok(!svg.includes('<script'));
			assert.ok(svg.includes('#d4d4d4'));
		}
	});
});
