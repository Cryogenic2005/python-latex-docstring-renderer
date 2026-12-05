import * as assert from 'assert';
import { composeHoverMarkdown, stripPylanceSignature } from '../../src/composer/hoverComposer.js';
import { MathRenderer } from '../../src/renderer/mathRenderer.js';
import type { ExtensionConfig } from '../../src/types.js';

const BASE_CONFIG: ExtensionConfig = {
	enabled: true,
	displayMode: 'full',
	style: {
		foregroundColor: '#d4d4d4',
		scale: 1.0,
	},
	showErrorHint: true,
};

suite('hoverComposer', () => {
	const renderer = new MathRenderer(32);

	test('strips leading Pylance signature block and separator', () => {
		const pylance = [
			'```python',
			'(function) def norm(x: list[float]) -> float',
			'```',
			'---',
			'Compute the norm $x^2$.',
		].join('\n');

		assert.strictEqual(stripPylanceSignature(pylance), 'Compute the norm $x^2$.');
	});

	test('returns undefined when no LaTeX is present', () => {
		const result = composeHoverMarkdown(
			{
				pylanceMarkdown: '```python\n(function) def f() -> None\n```\n---\nPlain docs.',
				rawDocstring: 'Plain docs.',
				config: BASE_CONFIG,
			},
			renderer
		);
		assert.strictEqual(result, undefined);
	});

	test('renders math in-place while preserving Pylance formatted Markdown', () => {
		const pylance = [
			'```python',
			'(function) def norm(x: ndarray) -> float',
			'```',
			'---',
			'Compute the L2 norm \\(\\|x\\|_2\\).',
			'',
			'**Parameters**',
			'- `x`: Input vector $x \\in \\mathbb{R}^n$.',
		].join('\n');

		const result = composeHoverMarkdown(
			{ pylanceMarkdown: pylance, config: BASE_CONFIG },
			renderer
		);
		assert.ok(result);
		assert.ok(!result.includes('(function) def norm'));
		assert.ok(result.includes('**Parameters**'));
		assert.ok(result.includes('![math](data:image/svg+xml;base64,'));
	});

	test('reconciles Pylance-escaped math with exact raw docstring LaTeX', () => {
		const pylance = [
			'```python',
			'(function) def alpha() -> float',
			'```',
			'---',
			'Uses \\\\(\\\\alpha\\_1\\\\) here.',
		].join('\n');
		const raw = 'Uses \\(\\alpha_1\\) here.';

		const result = composeHoverMarkdown(
			{ pylanceMarkdown: pylance, rawDocstring: raw, config: BASE_CONFIG },
			renderer
		);
		assert.ok(result);
		assert.ok(result.includes('![math](data:image/svg+xml;base64,'));
		assert.ok(!result.includes('LaTeX error'));
	});

	test('falls back to raw docstring when Pylance strips math directives', () => {
		const pylance = '```python\n(function) def f() -> None\n```\n---\nCompute norm.';
		const raw = 'Compute norm.\n\n.. math::\n\n    \\|x\\|_2 = \\sqrt{\\sum x_i^2}';

		const result = composeHoverMarkdown(
			{ pylanceMarkdown: pylance, rawDocstring: raw, config: BASE_CONFIG },
			renderer
		);
		assert.ok(result);
		assert.ok(result.includes('![math](data:image/svg+xml;base64,'));
	});

	test('supports mathOnly compact display mode', () => {
		const result = composeHoverMarkdown(
			{
				pylanceMarkdown: 'Intro prose $x^2$ and more prose $$y^3$$.',
				config: { ...BASE_CONFIG, displayMode: 'mathOnly' },
			},
			renderer
		);
		assert.ok(result);
		assert.ok(!result.includes('Intro prose'));
		assert.ok(!result.includes('more prose'));
		const matches = result.match(/!\[math\]\(data:image\/svg\+xml;base64,/g);
		assert.strictEqual(matches?.length, 2);
	});

	test('falls back gracefully on malformed LaTeX while rendering valid expressions', () => {
		const result = composeHoverMarkdown(
			{
				pylanceMarkdown: 'Valid $x^2$ and broken $\\unknownMacro{1}$.',
				config: BASE_CONFIG,
			},
			renderer
		);
		assert.ok(result);
		assert.ok(result.includes('![math](data:image/svg+xml;base64,'));
		assert.ok(result.includes('`\\unknownMacro{1}`'));
		assert.ok(result.includes('*(LaTeX error)*'));
	});

	test('prefers rawDocstring over Pylance-corrupted multi-line $$ and \\[ blocks', () => {
		const raw = [
			'This function takes an integer argument and returns a string.',
			'',
			"Here's some latex math: $E=mc^2$ and a list:",
			'',
			'$$',
			'F = ma',
			'$$',
			'',
			'\\[',
			'\\psi(x) = \\sum_{n=0}^{\\infty} a_n \\phi_n(x)',
			'\\]',
			'',
			"Here's a displayed equation:",
			'',
			'\\[',
			'\\frac{d}{dx} e^x = e^x',
			'\\]',
		].join('\n');

		// Simulate Pylance turning $$ F = ma $$ into bold text, injecting <ul>, and losing \f
		const pylance = [
			'```python',
			'(function) def f(x: int) -> str',
			'```',
			'---',
			'This function takes an integer argument and returns a string.',
			'',
			"Here's some latex math: $E=mc^2$ and a list:",
			'',
			'**F = ma**',
			'',
			'\\[',
			'\\psi(x) = \\sum_{n=0}^{\\infty} a_n \\phi_n(x)',
			'\\]',
			'',
			"Here's a displayed equation:",
			'',
			'\\[',
			'<ul>\x0crac{d}{dx} e^x = e^x</ul>',
			'\\]',
		].join('\n');

		const result = composeHoverMarkdown(
			{ pylanceMarkdown: pylance, rawDocstring: raw, config: BASE_CONFIG },
			renderer
		);
		assert.ok(result);
		const matches = result.match(/!\[math\]\(data:image\/svg\+xml;base64,/g);
		assert.strictEqual(matches?.length, 4);
		assert.ok(!result.includes('**F = ma**'));
		assert.ok(!result.includes('<ul>'));
		assert.ok(!result.includes('LaTeX error'));
	});

	test('sanitizes triple-escaped delimiters and HTML entities in Pylance fallback', () => {
		const pylance = [
			'```python',
			'(function) def builtin_fn() -> None',
			'```',
			'---',
			'Formula:',
			'',
			'\\\\\\[',
			'&nbsp;&nbsp;\\begin{aligned} a &lt; b &amp;= c &gt; d \\end{aligned}',
			'\\\\\\]',
		].join('\n');

		const result = composeHoverMarkdown(
			{ pylanceMarkdown: pylance, config: BASE_CONFIG },
			renderer
		);
		assert.ok(result);
		assert.ok(result.includes('![math](data:image/svg+xml;base64,'));
		assert.ok(!result.includes('&nbsp;'));
		assert.ok(!result.includes('LaTeX error'));
	});
});
