import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Integration Suite', () => {
	test('renders LaTeX SVG hover on Python docstring with math', async () => {
		const doc = await vscode.workspace.openTextDocument({
			language: 'python',
			content: [
				'def norm(x):',
				'    r"""Compute L2 norm $\\|x\\|_2$."""',
				'    return x',
			].join('\n'),
		});
		await vscode.window.showTextDocument(doc);

		const ext = vscode.extensions.getExtension('cryogenic.python-latex-docstring-renderer');
		assert.ok(ext, 'Extension not found in test host');
		await ext.activate();

		const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
			'vscode.executeHoverProvider',
			doc.uri,
			new vscode.Position(0, 5)
		);

		assert.ok(hovers && hovers.length > 0, 'Expected at least one hover result');
		const allMarkdown = hovers
			.flatMap((h) => h.contents)
			.map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
			.join('\n');

		assert.ok(
			allMarkdown.includes('data:image/svg+xml;base64,'),
			`Expected rendered SVG data URI in hover, got: ${allMarkdown}`
		);
	});

	test('returns no extra hover when Python docstring has no LaTeX', async () => {
		const doc = await vscode.workspace.openTextDocument({
			language: 'python',
			content: [
				'def plain(x):',
				'    """Just plain documentation with $10 price."""',
				'    return x',
			].join('\n'),
		});
		await vscode.window.showTextDocument(doc);

		const ext = vscode.extensions.getExtension('cryogenic.python-latex-docstring-renderer');
		assert.ok(ext, 'Extension not found in test host');
		await ext.activate();

		const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
			'vscode.executeHoverProvider',
			doc.uri,
			new vscode.Position(0, 5)
		);

		const allMarkdown = (hovers ?? [])
			.flatMap((h) => h.contents)
			.map((c) => (c instanceof vscode.MarkdownString ? c.value : String(c)))
			.join('\n');

		assert.ok(!allMarkdown.includes('data:image/svg+xml;base64,'));
	});
});
