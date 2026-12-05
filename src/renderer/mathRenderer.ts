import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js';

import { LruCache } from '../cache/lruCache.js';
import type { RenderResult, RenderStyle } from '../types.js';

const MAX_EXPRESSION_LENGTH = 4096;
const DEFAULT_CACHE_SIZE = 256;
const BASE_EX_IN_PX = 8.5;
const SAFE_PACKAGES = ['base', 'ams', 'boldsymbol', 'newcommand', 'mathtools'];

function sanitizeColor(color: string, fallback: string): string {
	const trimmed = color.trim();
	if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed) || /^(?:rgb|rgba|hsl|hsla)\([0-9.,%\s]+\)$/.test(trimmed) || /^[a-zA-Z]{3,20}$/.test(trimmed)) {
		return trimmed;
	}
	return fallback;
}

function scaleExDimensions(svg: string, scale: number): string {
	const factor = BASE_EX_IN_PX * Math.min(3.0, Math.max(0.5, scale));
	return svg.replace(
		/\b(width|height)="([0-9.]+)ex"/g,
		(_match, attr: string, value: string) => {
			const px = Math.max(1, Number.parseFloat(value) * factor);
			return `${attr}="${px.toFixed(1)}px"`;
		}
	);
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

		const tex = new TeX({
			packages: SAFE_PACKAGES,
			formatError(_jax: unknown, err: Error): never {
				throw err;
			},
		});
		const svg = new SVG({
			fontCache: 'none',
		});
		const htmlDoc = mathjax.document('', {
			InputJax: tex,
			OutputJax: svg,
		});

		this.pipeline = {
			convert(latex: string, display: boolean): string {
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

			let styledSvg = rawSvg.replace(/currentColor/g, fg);
			styledSvg = scaleExDimensions(styledSvg, scale);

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
