import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { SVG } from 'mathjax-full/js/output/svg.js';

import { LruCache } from '../cache/lruCache.js';
import type { RenderResult, RenderStyle } from '../types.js';

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_MACROS = 256;
const MAX_BUFFER = 4096;
const MAX_SVG_LENGTH = 512 * 1024;
const MAX_SVG_DIMENSION_PX = 4096;
const DEFAULT_CACHE_SIZE = 256;
const BASE_EX_IN_PX = 7.0;
const SAFE_PACKAGES = ['base', 'ams', 'boldsymbol', 'mathtools'];

const DISALLOWED_MACROS = new Set<string>([
	'def',
	'gdef',
	'edef',
	'xdef',
	'let',
	'newcommand',
	'renewcommand',
	'providecommand',
	'newenvironment',
	'renewenvironment',
	'DeclarePairedDelimiter',
	'DeclarePairedDelimiterX',
	'DeclarePairedDelimiterXPP',
	'DeclareMathOperator',
	'newtagform',
	'renewtagform',
	'mathtoolsset',
]);

function containsDisallowedMacro(latex: string): boolean {
	let i = 0;
	while (i < latex.length) {
		if (latex[i] !== '\\') {
			i++;
			continue;
		}
		let run = 0;
		while (i + run < latex.length && latex[i + run] === '\\') {
			run++;
		}
		i += run;
		if (run % 2 === 1 && i < latex.length) {
			const nameStart = i;
			while (i < latex.length && /[a-zA-Z]/.test(latex[i])) {
				i++;
			}
			if (i > nameStart && DISALLOWED_MACROS.has(latex.slice(nameStart, i))) {
				return true;
			}
		}
	}
	return false;
}

function sanitizeColor(color: string, fallback: string): string {
	const trimmed = color.trim();
	if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed) || /^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)$/.test(trimmed) || /^[a-zA-Z]{3,20}$/.test(trimmed)) {
		return trimmed;
	}
	return fallback;
}

function scaleExDimensions(svg: string, scale: number): { svg: string; exceeded: boolean } {
	const factor = BASE_EX_IN_PX * Math.min(3.0, Math.max(0.5, scale));
	let exceeded = false;
	const scaled = svg.replace(
		/\b(width|height)="([0-9.]+)ex"/g,
		(_match, attr: string, value: string) => {
			const px = Math.max(1, Number.parseFloat(value) * factor);
			if (!Number.isFinite(px) || px > MAX_SVG_DIMENSION_PX) {
				exceeded = true;
			}
			return `${attr}="${px.toFixed(1)}px"`;
		}
	);
	return { svg: scaled, exceeded };
}

interface MathJaxPipeline {
	convert(latex: string, display: boolean): string;
}

export class MathRenderer {
	private readonly cache: LruCache<string, RenderResult>;
	private pipeline: MathJaxPipeline | undefined;

	constructor(cacheSize: number = DEFAULT_CACHE_SIZE) {
		this.cache = new LruCache<string, RenderResult>(cacheSize);
	}

	private ensurePipeline(): MathJaxPipeline {
		if (this.pipeline) {
			return this.pipeline;
		}
		const adaptor = liteAdaptor();
		RegisterHTMLHandler(adaptor);

		const svg = new SVG({
			fontCache: 'none',
		});

		this.pipeline = {
			convert(latex: string, display: boolean): string {
				const tex = new TeX({
					packages: SAFE_PACKAGES,
					maxMacros: MAX_MACROS,
					maxBuffer: MAX_BUFFER,
					formatError(_jax: unknown, err: Error): never {
						throw err;
					},
				});
				const htmlDoc = mathjax.document('', {
					InputJax: tex,
					OutputJax: svg,
				});
				const node = htmlDoc.convert(latex, { display });
				return adaptor.innerHTML(node);
			},
		};
		return this.pipeline;
	}

	render(latex: string, display: boolean, style: RenderStyle): RenderResult {
		const trimmed = latex.trim();
		if (trimmed.length === 0) {
			return { ok: false, raw: latex, error: 'Empty LaTeX expression' };
		}
		if (trimmed.length > MAX_EXPRESSION_LENGTH) {
			return { ok: false, raw: latex, error: 'LaTeX expression exceeds maximum length' };
		}
		if (containsDisallowedMacro(trimmed)) {
			return { ok: false, raw: latex, error: 'Disallowed LaTeX macro' };
		}

		const fg = sanitizeColor(style.foregroundColor, '#d4d4d4');
		const bg = style.backgroundColor ? sanitizeColor(style.backgroundColor, '') : '';
		const scale = Number.isFinite(style.scale) ? style.scale : 1.0;

		const cacheKey = `${display ? 'D' : 'I'}|${fg}|${bg}|${scale}|${trimmed}`;
		const cached = this.cache.get(cacheKey);
		if (cached) {
			return cached;
		}

		try {
			const rawSvg = this.ensurePipeline().convert(trimmed, display);
			if (!rawSvg.includes('<svg') || rawSvg.includes('data-mml-node="merror"')) {
				const errResult: RenderResult = {
					ok: false,
					raw: latex,
					error: 'Invalid LaTeX expression',
				};
				this.cache.set(cacheKey, errResult);
				return errResult;
			}

			if (rawSvg.length > MAX_SVG_LENGTH) {
				const errResult: RenderResult = {
					ok: false,
					raw: latex,
					error: 'Rendered SVG exceeds maximum size',
				};
				this.cache.set(cacheKey, errResult);
				return errResult;
			}

			let styledSvg = rawSvg.replace(/currentColor/g, fg);
			const scaled = scaleExDimensions(styledSvg, scale);
			if (scaled.exceeded) {
				const errResult: RenderResult = {
					ok: false,
					raw: latex,
					error: 'Rendered SVG exceeds maximum dimensions',
				};
				this.cache.set(cacheKey, errResult);
				return errResult;
			}
			styledSvg = scaled.svg;

			if (bg.length > 0) {
				styledSvg = styledSvg.replace(
					/<svg([^>]*)>/,
					`<svg$1><rect width="100%" height="100%" fill="${bg}"/>`
				);
			}

			const base64 = Buffer.from(styledSvg, 'utf8').toString('base64');
			const result: RenderResult = {
				ok: true,
				dataUri: `data:image/svg+xml;base64,${base64}`,
			};
			this.cache.set(cacheKey, result);
			return result;
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Failed to render LaTeX';
			const errResult: RenderResult = {
				ok: false,
				raw: latex,
				error: message,
			};
			this.cache.set(cacheKey, errResult);
			return errResult;
		}
	}

	clearCache(): void {
		this.cache.clear();
	}
}
