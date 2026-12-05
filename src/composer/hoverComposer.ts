import { scanMathSegments } from '../parser/mathScanner.js';
import type { MathRenderer } from '../renderer/mathRenderer.js';
import type { DocSegment, ExtensionConfig, MathSegment } from '../types.js';

export interface ComposeInput {
	readonly pylanceMarkdown?: string;
	readonly rawDocstring?: string;
	readonly config: ExtensionConfig;
}

export function stripPylanceSignature(markdown: string): string {
	let text = markdown.replace(/\r\n/g, '\n').trimStart();

	// Strip one or more leading ```python ... ``` signature blocks and optional --- separators
	while (true) {
		const fenceMatch = text.match(/^```(?:python|py)?\n[\s\S]*?\n```[ \t]*(?:\n|$)/);
		if (!fenceMatch) {
			break;
		}
		text = text.slice(fenceMatch[0].length).trimStart();
		const hrMatch = text.match(/^(?:---+|___+|\*\*\*+)[ \t]*(?:\n|$)/);
		if (hrMatch) {
			text = text.slice(hrMatch[0].length).trimStart();
		}
	}

	return text.trim();
}

function unescapePylanceMathDelimiters(markdown: string): string {
	// Split on fenced code blocks and inline code spans so we don't touch code
	const parts = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
	return parts
		.map((part, idx) => {
			if (idx % 2 === 1) {
				return part;
			}
			return part
				.replace(/\\{2,}\(/g, '\\(')
				.replace(/\\{2,}\)/g, '\\)')
				.replace(/\\{2,}\[/g, '\\[')
				.replace(/\\{2,}\]/g, '\\]')
				.replace(/\\{2,}begin\{/g, '\\begin{')
				.replace(/\\{2,}end\{/g, '\\end{');
		})
		.join('');
}

function sanitizePylanceMathLatex(latex: string): string {
	return latex
		.replace(/&nbsp;/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.trim();
}

function formatFallback(segment: MathSegment, showErrorHint: boolean): string {
	const hint = showErrorHint ? ' *(LaTeX error)*' : '';
	if (segment.display) {
		const hintLine = showErrorHint ? '\n*(LaTeX error)*' : '';
		return `\n\n\`\`\`tex\n${segment.latex}\n\`\`\`${hintLine}\n\n`;
	}
	return `\`${segment.latex}\`${hint}`;
}

function renderSegment(
	segment: MathSegment,
	renderer: MathRenderer,
	config: ExtensionConfig
): string {
	const result = renderer.render(segment.latex, segment.display, config.style);
	if (!result.ok) {
		return formatFallback(segment, config.showErrorHint);
	}
	if (segment.display) {
		return `\n\n![math](${result.dataUri})\n\n`;
	}
	return `![math](${result.dataUri})`;
}

function selectSegments(
	pylanceMarkdown?: string,
	rawDocstring?: string
): DocSegment[] {
	if (rawDocstring) {
		const rawSegments = scanMathSegments(rawDocstring);
		if (rawSegments.some((s) => s.type === 'math')) {
			return rawSegments;
		}
	}

	if (!pylanceMarkdown) {
		return [];
	}

	const cleanedPylance = unescapePylanceMathDelimiters(stripPylanceSignature(pylanceMarkdown));
	if (cleanedPylance.length === 0) {
		return [];
	}

	return scanMathSegments(cleanedPylance).map((seg) =>
		seg.type === 'math'
			? { ...seg, latex: sanitizePylanceMathLatex(seg.latex) }
			: seg
	);
}

export function composeHoverMarkdown(
	input: ComposeInput,
	renderer: MathRenderer
): string | undefined {
	const segments = selectSegments(input.pylanceMarkdown, input.rawDocstring);
	const mathSegments = segments.filter((s): s is MathSegment => s.type === 'math');
	if (mathSegments.length === 0) {
		return undefined;
	}

	if (input.config.displayMode === 'mathOnly') {
		return mathSegments
			.map((seg) => renderSegment(seg, renderer, input.config).trim())
			.join('\n\n');
	}

	const rendered = segments
		.map((seg) =>
			seg.type === 'text' ? seg.value : renderSegment(seg, renderer, input.config)
		)
		.join('');

	return rendered.replace(/\n{3,}/g, '\n\n').trim();
}
