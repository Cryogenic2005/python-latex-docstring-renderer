export interface ExtractedDocstring {
	readonly text: string;
	readonly isRaw: boolean;
}

interface ParsedStringLiteral {
	readonly start: number;
	readonly end: number;
	readonly content: string;
	readonly isRaw: boolean;
}

function getLineStartOffsets(source: string): number[] {
	const offsets = [0];
	for (let i = 0; i < source.length; i++) {
		if (source[i] === '\n') {
			offsets.push(i + 1);
		}
	}
	return offsets;
}

function skipWhitespaceAndComments(source: string, index: number): number {
	let i = index;
	while (i < source.length) {
		const ch = source[i];
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
			i++;
			continue;
		}
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 ? source.length : nl + 1;
			continue;
		}
		break;
	}
	return i;
}

function parseStringLiteralAt(source: string, start: number): ParsedStringLiteral | undefined {
	let i = start;
	let prefix = '';
	while (i < source.length && prefix.length < 2 && /[rRuUbBfF]/.test(source[i])) {
		prefix += source[i];
		i++;
	}
	const quoteChar = source[i];
	if (quoteChar !== '"' && quoteChar !== "'") {
		return undefined;
	}
	const isTriple = source.startsWith(quoteChar.repeat(3), i);
	const quote = isTriple ? quoteChar.repeat(3) : quoteChar;
	const contentStart = i + quote.length;
	const isRaw = /[rR]/.test(prefix);

	let pos = contentStart;
	while (pos < source.length) {
		if (source[pos] === '\\') {
			pos += 2;
			continue;
		}
		if (!isTriple && source[pos] === '\n') {
			return undefined;
		}
		if (source.startsWith(quote, pos)) {
			const content = source.slice(contentStart, pos);
			return {
				start,
				end: pos + quote.length,
				content,
				isRaw,
			};
		}
		pos++;
	}
	return undefined;
}

function dedentDocstring(raw: string): string {
	const lines = raw.replace(/\r\n/g, '\n').split('\n');
	if (lines.length === 0) {
		return '';
	}
	const firstLine = lines[0].trimEnd();
	let minIndent = Number.POSITIVE_INFINITY;
	for (let i = 1; i < lines.length; i++) {
		const expanded = lines[i].replace(/\t/g, '    ');
		const stripped = expanded.trimStart();
		if (stripped.length > 0) {
			const indent = expanded.length - stripped.length;
			if (indent < minIndent) {
				minIndent = indent;
			}
		}
	}

	const normalized: string[] = [firstLine.trimStart()];
	const stripCount = Number.isFinite(minIndent) ? minIndent : 0;
	for (let i = 1; i < lines.length; i++) {
		const expanded = lines[i].replace(/\t/g, '    ');
		normalized.push(expanded.slice(stripCount).trimEnd());
	}

	while (normalized.length > 0 && normalized[0] === '') {
		normalized.shift();
	}
	while (normalized.length > 0 && normalized[normalized.length - 1] === '') {
		normalized.pop();
	}
	return normalized.join('\n');
}

function findHeaderColon(source: string, start: number): number {
	let i = start;
	let depth = 0;

	while (i < source.length) {
		const ch = source[i];
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 ? source.length : nl + 1;
			continue;
		}
		if (ch === '"' || ch === "'") {
			const parsed = parseStringLiteralAt(source, i);
			if (parsed) {
				i = parsed.end;
				continue;
			}
		}
		if (ch === '(' || ch === '[' || ch === '{') {
			depth++;
		} else if (ch === ')' || ch === ']' || ch === '}') {
			depth = Math.max(0, depth - 1);
		} else if (ch === ':' && depth === 0) {
			return i;
		}
		i++;
	}
	return -1;
}

export function extractDocstringAtDefinition(
	source: string,
	definitionLine: number
): ExtractedDocstring | undefined {
	const offsets = getLineStartOffsets(source);
	if (definitionLine < 0 || definitionLine >= offsets.length) {
		return undefined;
	}

	let pos = skipWhitespaceAndComments(source, offsets[definitionLine]);

	// Skip decorators if definition points to a decorator line
	while (pos < source.length && source[pos] === '@') {
		const nl = source.indexOf('\n', pos);
		if (nl === -1) {
			return undefined;
		}
		pos = skipWhitespaceAndComments(source, nl + 1);
	}

	const startsDefOrClass =
		/^(?:async\s+def|def|class)\b/.test(source.slice(pos, pos + 20));

	if (startsDefOrClass) {
		const colonIdx = findHeaderColon(source, pos);
		if (colonIdx === -1) {
			return undefined;
		}
		const bodyStart = skipWhitespaceAndComments(source, colonIdx + 1);
		const literal = parseStringLiteralAt(source, bodyStart);
		if (!literal) {
			return undefined;
		}
		return {
			text: dedentDocstring(literal.content),
			isRaw: literal.isRaw,
		};
	}

	// Module-level docstring at line 0
	if (definitionLine === 0) {
		const literal = parseStringLiteralAt(source, pos);
		if (literal) {
			return {
				text: dedentDocstring(literal.content),
				isRaw: literal.isRaw,
			};
		}
	}

	return undefined;
}

export function extractDocstringAtPosition(
	source: string,
	line: number,
	character: number
): ExtractedDocstring | undefined {
	const offsets = getLineStartOffsets(source);
	if (line < 0 || line >= offsets.length) {
		return undefined;
	}
	const targetOffset = offsets[line] + character;

	let i = 0;
	while (i < source.length) {
		const ch = source[i];
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 ? source.length : nl + 1;
			continue;
		}
		if (ch === '"' || ch === "'" || (/[rRuUbBfF]/.test(ch) && i + 1 < source.length)) {
			const literal = parseStringLiteralAt(source, i);
			if (literal) {
				if (targetOffset >= literal.start && targetOffset <= literal.end) {
					// Confirm standalone string statement (only whitespace precedes on its line)
					let lineStart = literal.start;
					while (lineStart > 0 && source[lineStart - 1] !== '\n') {
						lineStart--;
					}
					const prefixOnLine = source.slice(lineStart, literal.start).trim();
					if (prefixOnLine === '') {
						return {
							text: dedentDocstring(literal.content),
							isRaw: literal.isRaw,
						};
					}
					return undefined;
				}
				i = literal.end;
				continue;
			}
		}
		i++;
	}

	return undefined;
}
