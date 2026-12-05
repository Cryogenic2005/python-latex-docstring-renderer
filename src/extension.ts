import * as vscode from 'vscode';
import { MathRenderer } from './renderer/mathRenderer.js';
import { PythonLatexHoverProvider } from './vscode/hoverProvider.js';

export function activate(context: vscode.ExtensionContext): void {
	const renderer = new MathRenderer();
	const hoverProvider = new PythonLatexHoverProvider(renderer);

	const hoverRegistration = vscode.languages.registerHoverProvider(
		{ language: 'python' },
		hoverProvider
	);

	const configListener = vscode.workspace.onDidChangeConfiguration((event) => {
		if (
			event.affectsConfiguration('pythonLatexDocstring') ||
			event.affectsConfiguration('workbench.colorCustomizations')
		) {
			renderer.clearCache();
		}
	});

	context.subscriptions.push(hoverRegistration, configListener);
}

export function deactivate(): void {
	// Resources are disposed via context.subscriptions
}
