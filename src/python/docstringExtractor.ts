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

const MAX_SCAN_WINDOW = 65_536;

function findLineStartOffset(source: string, targetLine: number): number {
	if (targetLine < 0) {
		return -1;
	}
	let line = 0;
	let offset = 0;
	while (line < targetLine) {
		const nl = source.indexOf('\n', offset);
		if (nl === -1) {
			return -1;
		}
		offset = nl + 1;
		line++;
	}
	return offset;
}

function skipWhitespaceAndComments(source: string, index: number, limit: number): number {
	let i = index;
	while (i < limit) {
		const ch = source[i];
		if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
			i++;
			continue;
		}
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 || nl >= limit ? limit : nl + 1;
			continue;
		}
		break;
	}
	return i;
}

function parseStringLiteralAt(
	source: string,
	start: number,
	limit: number
): ParsedStringLiteral | undefined {
	let i = start;
	let prefix = '';
	while (i < limit && prefix.length < 2 && /[rRuUbBfF]/.test(source[i])) {
		prefix += source[i];
		i++;
	}
	if (i >= limit) {
		return undefined;
	}
	const quoteChar = source[i];
	if (quoteChar !== '"' && quoteChar !== "'") {
		return undefined;
	}
	const isTriple = i + 3 <= limit && source.startsWith(quoteChar.repeat(3), i);
	const quote = isTriple ? quoteChar.repeat(3) : quoteChar;
	const contentStart = i + quote.length;
	const isRaw = /[rR]/.test(prefix);

	let pos = contentStart;
	while (pos < limit) {
		if (source[pos] === '\\') {
			pos += 2;
			continue;
		}
		if (!isTriple && source[pos] === '\n') {
			return undefined;
		}
		if (pos + quote.length <= limit && source.startsWith(quote, pos)) {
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

function findHeaderColon(source: string, start: number, limit: number): number {
	let i = start;
	let depth = 0;

	while (i < limit) {
		const ch = source[i];
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 || nl >= limit ? limit : nl + 1;
			continue;
		}
		if (ch === '"' || ch === "'") {
			const parsed = parseStringLiteralAt(source, i, limit);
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

function skipDecorator(source: string, start: number, limit: number): number {
	let i = start;
	let depth = 0;

	while (i < limit) {
		const ch = source[i];
		if (ch === '#') {
			const nl = source.indexOf('\n', i);
			i = nl === -1 || nl >= limit ? limit : nl;
			if (depth === 0) {
				return i < limit ? i + 1 : i;
			}
			continue;
		}
		if (ch === '"' || ch === "'") {
			const parsed = parseStringLiteralAt(source, i, limit);
			if (parsed) {
				i = parsed.end;
				continue;
			}
		}
		if (ch === '(' || ch === '[' || ch === '{') {
			depth++;
		} else if (ch === ')' || ch === ']' || ch === '}') {
			depth = Math.max(0, depth - 1);
		} else if (ch === '\n' && depth === 0) {
			return i + 1;
		}
		i++;
	}
	return limit;
}

export function extractDocstringAtDefinition(
	source: string,
	definitionLine: number
): ExtractedDocstring | undefined {
	const lineOffset = findLineStartOffset(source, definitionLine);
	if (lineOffset === -1) {
		return undefined;
	}

	const limit = Math.min(source.length, lineOffset + MAX_SCAN_WINDOW);
	let pos = skipWhitespaceAndComments(source, lineOffset, limit);

	// Skip decorators if definition points to a decorator line
	while (pos < limit && source[pos] === '@') {
		pos = skipWhitespaceAndComments(source, skipDecorator(source, pos, limit), limit);
	}

	const startsDefOrClass =
		/^(?:async\s+def|def|class)\b/.test(source.slice(pos, Math.min(limit, pos + 20)));

	if (startsDefOrClass) {
		const colonIdx = findHeaderColon(source, pos, limit);
		if (colonIdx === -1) {
			return undefined;
		}
		const bodyStart = skipWhitespaceAndComments(source, colonIdx + 1, limit);
		const literal = parseStringLiteralAt(source, bodyStart, limit);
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
		const literal = parseStringLiteralAt(source, pos, limit);
		if (literal) {
			return {
				text: dedentDocstring(literal.content),
				isRaw: literal.isRaw,
			};
		}
	}

	return undefined;
}
