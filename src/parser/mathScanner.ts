import type { DocSegment, MathDelimiterKind } from '../types.js';

const MAX_SCAN_INPUT_LENGTH = 65_536;
const MAX_ENV_NESTING_DEPTH = 32;

const MATH_ENVIRONMENTS = new Set<string>([
	'matrix',
	'pmatrix',
	'bmatrix',
	'Bmatrix',
	'vmatrix',
	'Vmatrix',
	'smallmatrix',
	'align',
	'align*',
	'aligned',
	'cases',
	'dcases',
	'equation',
	'equation*',
	'gather',
	'gather*',
	'multline',
	'multline*',
	'split',
	'array',
]);

function isEscaped(text: string, index: number): boolean {
	let backslashes = 0;
	let i = index - 1;
	while (i >= 0 && text[i] === '\\') {
		backslashes++;
		i--;
	}
	return backslashes % 2 === 1;
}

function isAtLineStart(text: string, index: number): boolean {
	if (index === 0) {
		return true;
	}
	let i = index - 1;
	while (i >= 0 && (text[i] === ' ' || text[i] === '\t')) {
		i--;
	}
	return i < 0 || text[i] === '\n' || text[i] === '\r';
}

function getLineIndent(text: string, lineStart: number): number {
	let indent = 0;
	let i = lineStart;
	while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
		indent += text[i] === '\t' ? 4 : 1;
		i++;
	}
	return indent;
}

function findLineStart(text: string, index: number): number {
	let i = index;
	while (i > 0 && text[i - 1] !== '\n') {
		i--;
	}
	return i;
}

function findLineEnd(text: string, index: number): number {
	const nl = text.indexOf('\n', index);
	return nl === -1 ? text.length : nl;
}

function tryMatchFencedCode(text: string, index: number): number {
	if (!isAtLineStart(text, index)) {
		return -1;
	}
	const ch = text[index];
	if (ch !== '`' && ch !== '~') {
		return -1;
	}
	let fenceLen = 0;
	while (index + fenceLen < text.length && text[index + fenceLen] === ch) {
		fenceLen++;
	}
	if (fenceLen < 3) {
		return -1;
	}

	let pos = findLineEnd(text, index);
	if (pos < text.length) {
		pos++; // skip \n
	}
	while (pos < text.length) {
		const lineEnd = findLineEnd(text, pos);
		const line = text.slice(pos, lineEnd).replace(/\r$/, '');
		const trimmed = line.trimStart();
		if (trimmed.startsWith(ch.repeat(fenceLen)) && trimmed.slice(fenceLen).trim() === '') {
			return lineEnd < text.length ? lineEnd + 1 : lineEnd;
		}
		pos = lineEnd < text.length ? lineEnd + 1 : text.length;
	}
	return text.length;
}

function tryMatchDoctest(text: string, index: number): number {
	if (!isAtLineStart(text, index)) {
		return -1;
	}
	if (!text.startsWith('>>>', index)) {
		return -1;
	}
	let pos = findLineEnd(text, index);
	if (pos < text.length) {
		pos++;
	}
	while (pos < text.length) {
		const lineEnd = findLineEnd(text, pos);
		const trimmed = text.slice(pos, lineEnd).trimStart();
		if (trimmed.startsWith('>>>') || trimmed.startsWith('...')) {
			pos = lineEnd < text.length ? lineEnd + 1 : lineEnd;
		} else {
			break;
		}
	}
	return pos;
}

function tryMatchInlineCode(text: string, index: number, exhausted: Set<string>): number {
	if (text[index] !== '`') {
		return -1;
	}
	let ticks = 0;
	while (index + ticks < text.length && text[index + ticks] === '`') {
		ticks++;
	}
	const key = `inline-code:${ticks}`;
	if (exhausted.has(key)) {
		return -1;
	}
	const closer = '`'.repeat(ticks);
	const closeIdx = text.indexOf(closer, index + ticks);
	if (closeIdx === -1) {
		exhausted.add(key);
		return -1;
	}
	return closeIdx + ticks;
}

function tryMatchRstMathBlock(text: string, index: number): { end: number; latex: string; raw: string } | undefined {
	if (!isAtLineStart(text, index) || !text.startsWith('.. math::', index)) {
		return undefined;
	}
	const lineStart = findLineStart(text, index);
	const baseIndent = getLineIndent(text, lineStart);
	const firstLineEnd = findLineEnd(text, index);
	const inlineRest = text.slice(index + '.. math::'.length, firstLineEnd).trim();

	const bodyLines: string[] = [];
	if (inlineRest.length > 0) {
		bodyLines.push(inlineRest);
	}

	let pos = firstLineEnd < text.length ? firstLineEnd + 1 : text.length;
	let endPos = firstLineEnd;
	let inOptions = true;

	while (pos < text.length) {
		const lineEnd = findLineEnd(text, pos);
		const rawLine = text.slice(pos, lineEnd).replace(/\r$/, '');
		const trimmed = rawLine.trim();

		if (trimmed === '') {
			inOptions = false;
			if (bodyLines.length > 0) {
				bodyLines.push('');
			}
			pos = lineEnd < text.length ? lineEnd + 1 : lineEnd;
			continue;
		}

		const indent = getLineIndent(text, pos);
		if (indent <= baseIndent) {
			break;
		}

		if (inOptions && /^:[a-zA-Z_-]+:/.test(trimmed)) {
			endPos = lineEnd;
			pos = lineEnd < text.length ? lineEnd + 1 : lineEnd;
			continue;
		}

		inOptions = false;
		bodyLines.push(rawLine);
		endPos = lineEnd;
		pos = lineEnd < text.length ? lineEnd + 1 : lineEnd;
	}

	// Trim trailing blank lines from bodyLines
	while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1].trim() === '') {
		bodyLines.pop();
	}

	if (bodyLines.length === 0) {
		return undefined;
	}

	// Dedent collected body lines
	const nonEmptyIndents = bodyLines
		.filter((l) => l.trim().length > 0)
		.map((l) => {
			const m = l.match(/^[ \t]*/);
			return m ? m[0].length : 0;
		});
	const minIndent = nonEmptyIndents.length > 0 ? Math.min(...nonEmptyIndents) : 0;
	const latex = bodyLines
		.map((l) => (l.length >= minIndent ? l.slice(minIndent) : l.trim()))
		.join('\n')
		.trim();

	return {
		end: endPos,
		latex,
		raw: text.slice(index, endPos),
	};
}

function tryMatchRstInlineMath(
	text: string,
	index: number,
	exhausted: Set<string>
): { end: number; latex: string; raw: string } | undefined {
	if (exhausted.has('rst-inline') || !text.startsWith(':math:`', index)) {
		return undefined;
	}
	const contentStart = index + ':math:`'.length;
	const closeIdx = text.indexOf('`', contentStart);
	if (closeIdx === -1) {
		exhausted.add('rst-inline');
		return undefined;
	}
	const latex = text.slice(contentStart, closeIdx).trim();
	if (latex.length === 0) {
		return undefined;
	}
	return {
		end: closeIdx + 1,
		latex,
		raw: text.slice(index, closeIdx + 1),
	};
}

function tryMatchDelimited(
	text: string,
	index: number,
	open: string,
	close: string,
	allowBlankLine: boolean,
	exhausted: Set<string>
): { end: number; latex: string; raw: string } | undefined {
	const key = `delim:${open}`;
	if (exhausted.has(key) || !text.startsWith(open, index) || isEscaped(text, index)) {
		return undefined;
	}
	let pos = index + open.length;
	while (pos < text.length) {
		if (!allowBlankLine && text[pos] === '\n') {
			const nextLineEnd = findLineEnd(text, pos + 1);
			if (text.slice(pos + 1, nextLineEnd).trim() === '') {
				return undefined;
			}
		}
		if (text.startsWith(close, pos) && !isEscaped(text, pos)) {
			const latex = text.slice(index + open.length, pos).trim();
			if (latex.length === 0) {
				return undefined;
			}
			const end = pos + close.length;
			return {
				end,
				latex,
				raw: text.slice(index, end),
			};
		}
		pos++;
	}
	exhausted.add(key);
	return undefined;
}

function tryMatchStandaloneEnv(
	text: string,
	index: number,
	exhausted: Set<string>
): { end: number; latex: string; raw: string } | undefined {
	if (!text.startsWith('\\begin{', index) || isEscaped(text, index)) {
		return undefined;
	}
	const nameEnd = text.indexOf('}', index + '\\begin{'.length);
	if (nameEnd === -1) {
		return undefined;
	}
	const envName = text.slice(index + '\\begin{'.length, nameEnd);
	if (!MATH_ENVIRONMENTS.has(envName)) {
		return undefined;
	}
	const key = `env:${envName}`;
	if (exhausted.has(key)) {
		return undefined;
	}

	const beginToken = `\\begin{${envName}}`;
	const endToken = `\\end{${envName}}`;
	let depth = 1;
	let sawEndToken = false;
	let pos = nameEnd + 1;

	while (pos < text.length) {
		if (text.startsWith(beginToken, pos) && !isEscaped(text, pos)) {
			depth++;
			if (depth > MAX_ENV_NESTING_DEPTH) {
				return undefined;
			}
			pos += beginToken.length;
			continue;
		}
		if (text.startsWith(endToken, pos) && !isEscaped(text, pos)) {
			sawEndToken = true;
			depth--;
			pos += endToken.length;
			if (depth === 0) {
				const raw = text.slice(index, pos);
				return {
					end: pos,
					latex: raw.trim(),
					raw,
				};
			}
			continue;
		}
		pos++;
	}
	if (!sawEndToken) {
		exhausted.add(key);
	}
	return undefined;
}

function tryMatchInlineDollar(
	text: string,
	index: number,
	exhausted: Set<string>
): { end: number; latex: string; raw: string } | undefined {
	if (exhausted.has('inline-dollar') || text[index] !== '$' || isEscaped(text, index)) {
		return undefined;
	}
	// Do not match $$ here
	if (text[index + 1] === '$') {
		return undefined;
	}
	// Opening $ must not be followed by whitespace
	const afterOpen = text[index + 1];
	if (!afterOpen || /\s/.test(afterOpen)) {
		return undefined;
	}

	let pos = index + 1;
	let skippedCode = false;
	while (pos < text.length) {
		if (text[pos] === '\n') {
			const nextLineEnd = findLineEnd(text, pos + 1);
			const nextLineTrimmed = text.slice(pos + 1, nextLineEnd).trim();
			if (
				nextLineTrimmed === '' ||
				/^(?:[-*+]\s|\d+\.\s|#{1,6}\s|>>>|```|~~~|\.\.\s)/.test(nextLineTrimmed)
			) {
				return undefined;
			}
		}
		if (text[pos] === '`' && !isEscaped(text, pos)) {
			const codeEnd = tryMatchInlineCode(text, pos, exhausted);
			if (codeEnd !== -1) {
				skippedCode = true;
				pos = codeEnd;
				continue;
			}
		}
		if (text[pos] === '$' && !isEscaped(text, pos)) {
			// Closing $ must not be preceded by whitespace
			if (/\s/.test(text[pos - 1])) {
				return undefined;
			}
			// Closing $ must not be immediately followed by a digit (currency heuristic: "$10 and $20")
			const afterClose = text[pos + 1];
			if (afterClose && /\d/.test(afterClose)) {
				return undefined;
			}
			const latex = text.slice(index + 1, pos);
			if (latex.trim().length === 0) {
				return undefined;
			}
			return {
				end: pos + 1,
				latex,
				raw: text.slice(index, pos + 1),
			};
		}
		pos++;
	}
	if (!skippedCode) {
		exhausted.add('inline-dollar');
	}
	return undefined;
}

export function scanMathSegments(input: string): DocSegment[] {
	if (input.length > MAX_SCAN_INPUT_LENGTH) {
		return [{ type: 'text', value: input }];
	}

	const segments: DocSegment[] = [];
	const exhausted = new Set<string>();
	let textStart = 0;
	let i = 0;

	const flushText = (end: number) => {
		if (end > textStart) {
			segments.push({ type: 'text', value: input.slice(textStart, end) });
		}
	};

	const pushMath = (
		match: { end: number; latex: string; raw: string },
		display: boolean,
		kind: MathDelimiterKind
	) => {
		flushText(i);
		segments.push({
			type: 'math',
			latex: match.latex,
			raw: match.raw,
			display,
			kind,
		});
		i = match.end;
		textStart = i;
	};

	while (i < input.length) {
		// 1. Protected regions
		const fencedEnd = tryMatchFencedCode(input, i);
		if (fencedEnd !== -1) {
			i = fencedEnd;
			continue;
		}

		const doctestEnd = tryMatchDoctest(input, i);
		if (doctestEnd !== -1) {
			i = doctestEnd;
			continue;
		}

		// Check :math:`...` before inline code spans
		const rstInline = tryMatchRstInlineMath(input, i, exhausted);
		if (rstInline) {
			pushMath(rstInline, false, 'inline-rst');
			continue;
		}

		const inlineCodeEnd = tryMatchInlineCode(input, i, exhausted);
		if (inlineCodeEnd !== -1) {
			i = inlineCodeEnd;
			continue;
		}

		// 2. Display math
		const rstBlock = tryMatchRstMathBlock(input, i);
		if (rstBlock) {
			pushMath(rstBlock, true, 'display-rst');
			continue;
		}

		const displayDollar = tryMatchDelimited(input, i, '$$', '$$', true, exhausted);
		if (displayDollar) {
			pushMath(displayDollar, true, 'display-dollar');
			continue;
		}

		const displayBracket = tryMatchDelimited(input, i, '\\[', '\\]', true, exhausted);
		if (displayBracket) {
			pushMath(displayBracket, true, 'display-bracket');
			continue;
		}

		const envMatch = tryMatchStandaloneEnv(input, i, exhausted);
		if (envMatch) {
			pushMath(envMatch, true, 'display-env');
			continue;
		}

		// 3. Inline math
		const inlineParen = tryMatchDelimited(input, i, '\\(', '\\)', false, exhausted);
		if (inlineParen) {
			pushMath(inlineParen, false, 'inline-paren');
			continue;
		}

		const inlineDollar = tryMatchInlineDollar(input, i, exhausted);
		if (inlineDollar) {
			pushMath(inlineDollar, false, 'inline-dollar');
			continue;
		}

		i++;
	}

	flushText(input.length);
	return segments;
}

export function containsMath(input: string): boolean {
	return scanMathSegments(input).some((s) => s.type === 'math');
}
