import * as vscode from 'vscode';
import { composeHoverMarkdown } from '../composer/hoverComposer.js';
import {
	extractDocstringAtDefinition,
	extractDocstringAtPosition,
} from '../python/docstringExtractor.js';
import type { MathRenderer } from '../renderer/mathRenderer.js';
import { getExtensionConfig } from './themeAndConfig.js';

function extractHoverMarkdownText(hovers: readonly vscode.Hover[]): string | undefined {
	const parts: string[] = [];
	for (const hover of hovers) {
		for (const item of hover.contents) {
			if (typeof item === 'string') {
				if (item.trim().length > 0) {
					parts.push(item);
				}
			} else if (item instanceof vscode.MarkdownString) {
				if (item.value.trim().length > 0) {
					parts.push(item.value);
				}
			} else if ('value' in item && typeof item.value === 'string') {
				if (item.value.trim().length > 0) {
					parts.push(`\`\`\`${item.language}\n${item.value}\n\`\`\``);
				}
			}
		}
	}
	return parts.length > 0 ? parts.join('\n\n') : undefined;
}

function isLocationLink(
	item: vscode.Location | vscode.LocationLink
): item is vscode.LocationLink {
	return 'targetUri' in item;
}

export class PythonLatexHoverProvider implements vscode.HoverProvider {
	private readonly renderer: MathRenderer;
	private readonly inFlight = new Set<string>();

	constructor(renderer: MathRenderer) {
		this.renderer = renderer;
	}

	async provideHover(
		document: vscode.TextDocument,
		position: vscode.Position,
		token: vscode.CancellationToken
	): Promise<vscode.Hover | undefined> {
		const config = getExtensionConfig();
		if (!config.enabled || token.isCancellationRequested) {
			return undefined;
		}

		const guardKey = `${document.uri.toString()}:${position.line}:${position.character}`;
		if (this.inFlight.has(guardKey)) {
			return undefined;
		}

		this.inFlight.add(guardKey);
		try {
			const directDocstring = extractDocstringAtPosition(
				document.getText(),
				position.line,
				position.character
			);
			if (directDocstring) {
				const rendered = composeHoverMarkdown(
					{ rawDocstring: directDocstring.text, config },
					this.renderer
				);
				if (!rendered) {
					return undefined;
				}
				const md = new vscode.MarkdownString(rendered);
				md.isTrusted = false;
				return new vscode.Hover(md);
			}

			const [hovers, rawDocstring] = await Promise.all([
				this.fetchExistingHovers(document.uri, position),
				this.fetchRawDocstring(document, position),
			]);

			if (token.isCancellationRequested) {
				return undefined;
			}

			const pylanceMarkdown = hovers ? extractHoverMarkdownText(hovers) : undefined;
			const rendered = composeHoverMarkdown(
				{ pylanceMarkdown, rawDocstring, config },
				this.renderer
			);
			if (!rendered) {
				return undefined;
			}

			const md = new vscode.MarkdownString(rendered);
			md.isTrusted = false;
			return new vscode.Hover(md);
		} finally {
			this.inFlight.delete(guardKey);
		}
	}

	private async fetchExistingHovers(
		uri: vscode.Uri,
		position: vscode.Position
	): Promise<vscode.Hover[] | undefined> {
		try {
			return await vscode.commands.executeCommand<vscode.Hover[]>(
				'vscode.executeHoverProvider',
				uri,
				position
			);
		} catch {
			return undefined;
		}
	}

	private async fetchRawDocstring(
		document: vscode.TextDocument,
		position: vscode.Position
	): Promise<string | undefined> {
		try {
			const definitions = await vscode.commands.executeCommand<
				Array<vscode.Location | vscode.LocationLink>
			>('vscode.executeDefinitionProvider', document.uri, position);

			if (definitions && definitions.length > 0) {
				const first = definitions[0];
				const targetUri = isLocationLink(first) ? first.targetUri : first.uri;
				const targetLine = isLocationLink(first)
					? first.targetRange.start.line
					: first.range.start.line;

				const path = targetUri.path.toLowerCase();
				if (path.endsWith('.py') || path.endsWith('.pyi') || targetUri.toString() === document.uri.toString()) {
					const targetDoc =
						targetUri.toString() === document.uri.toString()
							? document
							: await vscode.workspace.openTextDocument(targetUri);
					const extracted = extractDocstringAtDefinition(targetDoc.getText(), targetLine);
					if (extracted) {
						return extracted.text;
					}
				}
			}
		} catch {
			// Fall through to local definition check
		}

		// Local fallback when hovering a def/class header without an active Python language server
		const localExtracted = extractDocstringAtDefinition(document.getText(), position.line);
		return localExtracted?.text;
	}
}
