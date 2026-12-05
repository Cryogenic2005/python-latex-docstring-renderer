import * as vscode from 'vscode';
import type { DisplayMode, ExtensionConfig } from '../types.js';

const THEME_DEFAULT_FOREGROUND: Record<vscode.ColorThemeKind, string> = {
	[vscode.ColorThemeKind.Light]: '#1e1e1e',
	[vscode.ColorThemeKind.Dark]: '#d4d4d4',
	[vscode.ColorThemeKind.HighContrastLight]: '#000000',
	[vscode.ColorThemeKind.HighContrast]: '#ffffff',
};

function resolveThemeForegroundColor(): string {
	const customizations = vscode.workspace
		.getConfiguration('workbench')
		.get<Record<string, unknown>>('colorCustomizations');

	if (customizations) {
		const hoverFg = customizations['editorHoverWidget.foreground'];
		if (typeof hoverFg === 'string' && hoverFg.trim().length > 0) {
			return hoverFg.trim();
		}
		const editorFg = customizations['editor.foreground'];
		if (typeof editorFg === 'string' && editorFg.trim().length > 0) {
			return editorFg.trim();
		}
	}

	return THEME_DEFAULT_FOREGROUND[vscode.window.activeColorTheme.kind] ?? '#d4d4d4';
}

export function getExtensionConfig(): ExtensionConfig {
	const cfg = vscode.workspace.getConfiguration('pythonLatexDocstring');
	const enabled = cfg.get<boolean>('enabled', true);
	const rawDisplayMode = cfg.get<string>('displayMode', 'full');
	const displayMode: DisplayMode = rawDisplayMode === 'mathOnly' ? 'mathOnly' : 'full';
	const fgOverride = cfg.get<string>('foregroundColor', '').trim();
	const bgOverride = cfg.get<string>('backgroundColor', '').trim();
	const scale = cfg.get<number>('scale', 1.0);
	const showErrorHint = cfg.get<boolean>('showErrorHint', true);

	return {
		enabled,
		displayMode,
		style: {
			foregroundColor: fgOverride.length > 0 ? fgOverride : resolveThemeForegroundColor(),
			backgroundColor: bgOverride.length > 0 ? bgOverride : undefined,
			scale,
		},
		showErrorHint,
	};
}
