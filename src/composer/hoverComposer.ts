import { scanMathSegments } from '../parser/mathScanner.js';
import type { MathRenderer } from '../renderer/mathRenderer.js';
import type { DocSegment, ExtensionConfig, MathSegment } from '../types.js';

const MAX_MATH_SEGMENTS_PER_HOVER = 50;
const MAX_HOVER_MARKDOWN_LENGTH = 90_000;

export interface ComposeInput {
	readonly pylanceMarkdown?: string;
	readonly rawDocstring?: string;
	readonly config: ExtensionConfig;
	readonly shouldCancel?: () => boolean;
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

function longestBacktickRun(text: string): number {
	let max = 0;
	let current = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] === '`') {
			current++;
			if (current > max) {
				max = current;
			}
		} else {
			current = 0;
		}
	}
	return max;
}

function wrapInlineCode(text: string): string {
	const singleLine = text.replace(/\r?\n/g, ' ');
	const ticks = '`'.repeat(longestBacktickRun(singleLine) + 1);
	const needsPadding =
		singleLine.startsWith('`') ||
		singleLine.endsWith('`') ||
		(singleLine.startsWith(' ') && singleLine.endsWith(' ') && singleLine.trim().length > 0);
	const body = needsPadding ? ` ${singleLine} ` : singleLine;
	return `${ticks}${body}${ticks}`;
}

function isSafeLinkTarget(rawTarget: string): boolean {
	// Strip optional title and surrounding angle brackets
	const destination = rawTarget.trim().split(/\s+/)[0].replace(/^<|>$/g, '');
	const normalized = destination.replace(/[\x00-\x20]/g, '');
	if (/^https?:\/\//i.test(normalized) || normalized.startsWith('#')) {
		return true;
	}
	// Reject any other URI scheme (command:, vscode:, file:, javascript:, data:, etc.) or HTML entity obfuscation
	if (normalized.includes(':') || normalized.includes('&#')) {
		return false;
	}
	return true;
}

function sanitizeMarkdownText(text: string): string {
	const parts = text.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g);
	return parts
		.map((part, idx) => {
			if (idx % 2 === 1) {
				return part;
			}
			// 1. Strip unsafe URI schemes from Markdown links and images (command:, vscode:, file:, javascript:, data:, etc.)
			let sanitized = part.replace(
				/(\\*)(!?)\[([^\]]*)\]\(\s*([^)]+)\)/g,
				(match, slashes: string, _bang: string, label: string, target: string) => {
					if (slashes.length % 2 === 1) {
						return match;
					}
					if (isSafeLinkTarget(target)) {
						return match;
					}
					return `${slashes}${label}`;
				}
			);
			// 2. Neutralize remaining Markdown image syntax (inline & reference) into inert plain text
			sanitized = sanitized.replace(/(\\*)!\[/g, (_m, slashes: string) =>
				slashes.length % 2 === 0 ? `${slashes}\\!\\[` : `${slashes}![`
			);
			// 3. Neutralize reference-style link definitions with unsafe URI schemes
			sanitized = sanitized.replace(
				/^([ \t]{0,3}\[[^\]]+\]:[ \t]*)(<?[^\s>]+>?)(.*)$/gm,
				(match, prefix: string, target: string) => {
					if (isSafeLinkTarget(target)) {
						return match;
					}
					return `${prefix}${wrapInlineCode(target)}`;
				}
			);
			// 4. Neutralize non-http(s) autolinks (<file:...>, <command:...>, <javascript:...>, etc.)
			sanitized = sanitized.replace(
				/<([a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]+)>/g,
				(match, uri: string) => {
					if (/^https?:\/\//i.test(uri)) {
						return match;
					}
					return wrapInlineCode(uri);
				}
			);
			return sanitized;
		})
		.join('');
}

function formatFallback(segment: MathSegment, showErrorHint: boolean): string {
	const hint = showErrorHint ? ' *(LaTeX error)*' : '';
	if (segment.display) {
		const fence = '`'.repeat(Math.max(3, longestBacktickRun(segment.latex) + 1));
		const hintLine = showErrorHint ? '\n*(LaTeX error)*' : '';
		return `\n\n${fence}tex\n${segment.latex}\n${fence}${hintLine}\n\n`;
	}
	return `${wrapInlineCode(segment.latex)}${hint}`;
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
	if (input.shouldCancel?.()) {
		return undefined;
	}

	const segments = selectSegments(input.pylanceMarkdown, input.rawDocstring);
	const mathSegments = segments.filter((s): s is MathSegment => s.type === 'math');
	if (mathSegments.length === 0) {
		return undefined;
	}

	let renderedCount = 0;

	if (input.config.displayMode === 'mathOnly') {
		const fallbacks = mathSegments.map((seg) => formatFallback(seg, false).trim());
		let remainingFallbackLen = fallbacks.reduce((sum, fb) => sum + fb.length + 2, 0);
		let currentLen = 0;
		const renderedParts: string[] = [];

		for (let i = 0; i < mathSegments.length; i++) {
			if (input.shouldCancel?.()) {
				return undefined;
			}
			const seg = mathSegments[i];
			const fb = fallbacks[i];
			const sepLen = renderedParts.length > 0 ? 2 : 0;
			remainingFallbackLen -= fb.length + 2;

			if (renderedCount < MAX_MATH_SEGMENTS_PER_HOVER) {
				const candidate = renderSegment(seg, renderer, input.config).trim();
				if (currentLen + sepLen + candidate.length + remainingFallbackLen <= MAX_HOVER_MARKDOWN_LENGTH) {
					renderedCount++;
					renderedParts.push(candidate);
					currentLen += sepLen + candidate.length;
					continue;
				}
			}

			renderedParts.push(fb);
			currentLen += sepLen + fb.length;
		}
		return renderedParts.join('\n\n');
	}

	const prepared = segments.map((seg) =>
		seg.type === 'text'
			? { type: 'text' as const, value: sanitizeMarkdownText(seg.value) }
			: { type: 'math' as const, segment: seg, fallback: formatFallback(seg, false) }
	);
	let remainingBaseLen = prepared.reduce(
		(sum, item) => sum + (item.type === 'text' ? item.value.length : item.fallback.length),
		0
	);
	let currentLen = 0;
	const outputParts: string[] = [];

	for (const item of prepared) {
		if (item.type === 'text') {
			outputParts.push(item.value);
			remainingBaseLen -= item.value.length;
			currentLen += item.value.length;
			continue;
		}
		if (input.shouldCancel?.()) {
			return undefined;
		}
		remainingBaseLen -= item.fallback.length;
		if (renderedCount < MAX_MATH_SEGMENTS_PER_HOVER) {
			const candidate = renderSegment(item.segment, renderer, input.config);
			if (currentLen + candidate.length + remainingBaseLen <= MAX_HOVER_MARKDOWN_LENGTH) {
				renderedCount++;
				outputParts.push(candidate);
				currentLen += candidate.length;
				continue;
			}
		}
		outputParts.push(item.fallback);
		currentLen += item.fallback.length;
	}

	return outputParts.join('').replace(/\n{3,}/g, '\n\n').trim();
}
