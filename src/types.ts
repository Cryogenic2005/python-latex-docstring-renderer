export type DisplayMode = 'full' | 'mathOnly';

export interface RenderStyle {
	readonly foregroundColor: string;
	readonly backgroundColor?: string;
	readonly scale: number;
}

export interface ExtensionConfig {
	readonly enabled: boolean;
	readonly displayMode: DisplayMode;
	readonly style: RenderStyle;
	readonly showErrorHint: boolean;
}

export type MathDelimiterKind =
	| 'inline-dollar'
	| 'inline-paren'
	| 'inline-rst'
	| 'display-dollar'
	| 'display-bracket'
	| 'display-rst'
	| 'display-env';

export interface TextSegment {
	readonly type: 'text';
	readonly value: string;
}

export interface MathSegment {
	readonly type: 'math';
	readonly latex: string;
	readonly raw: string;
	readonly display: boolean;
	readonly kind: MathDelimiterKind;
}

export type DocSegment = TextSegment | MathSegment;

export type RenderResult =
	| { readonly ok: true; readonly dataUri: string }
	| { readonly ok: false; readonly raw: string; readonly error: string };
