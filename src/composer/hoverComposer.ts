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
				.replace(/\\\\\(/g, '\\(')
				.replace(/\\\\\)/g, '\\)')
				.replace(/\\\\\[/g, '\\[')
				.replace(/\\\\\]/g, '\\]')
				.replace(/\\\\begin\{/g, '\\begin{')
				.replace(/\\\\end\{/g, '\\end{');
		})
		.join('');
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

function selectAndReconcileSegments(
	pylanceMarkdown?: string,
	rawDocstring?: string
): DocSegment[] {
	const cleanedPylance = pylanceMarkdown
		? unescapePylanceMathDelimiters(stripPylanceSignature(pylanceMarkdown))
		: '';
	const pylanceSegments = cleanedPylance.length > 0 ? scanMathSegments(cleanedPylance) : [];
	const pylanceMathCount = pylanceSegments.filter((s) => s.type === 'math').length;

	const rawSegments = rawDocstring ? scanMathSegments(rawDocstring) : [];
	const rawMathSegments = rawSegments.filter((s): s is MathSegment => s.type === 'math');

	if (pylanceMathCount === 0) {
		return rawMathSegments.length > 0 ? rawSegments : [];
	}

	// If Pylance and raw docstring have the exact same math segment count,
	// substitute exact raw LaTeX payloads to undo any Pylance backslash/underscore escaping.
	if (rawMathSegments.length === pylanceMathCount) {
		let mathIdx = 0;
		return pylanceSegments.map((seg) => {
			if (seg.type !== 'math') {
				return seg;
			}
			const rawMath = rawMathSegments[mathIdx++];
			return {
				...seg,
				latex: rawMath.latex,
				display: rawMath.display,
			};
		});
	}

	return pylanceSegments;
}

export function composeHoverMarkdown(
	input: ComposeInput,
	renderer: MathRenderer
): string | undefined {
	const segments = selectAndReconcileSegments(input.pylanceMarkdown, input.rawDocstring);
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
