/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Commands Registration
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';

export class AikosCommandsContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-commands';

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this._registerCommands();
	}

	private _registerCommands(): void {
		// ── Status ──────────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.showStatus', async () => {
			const health = await this.aikosService.healthCheck();
			if (!health) {
				vscode.window.showWarningMessage('AIKOS: Cannot reach server. Check your configuration.');
				return;
			}

			const services = Object.entries(health.services)
				.map(([name, ok]) => `${ok ? '\u2705' : '\u274c'} ${name}`)
				.join('\n');

			vscode.window.showInformationMessage(
				`AIKOS ${health.version ?? ''}: ${health.status}\n${services}`,
				'Open Settings',
			).then(action => {
				if (action === 'Open Settings') {
					vscode.commands.executeCommand('workbench.action.openSettings', 'aikos');
				}
			});
		}));

		// ── Search ─────────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.searchKnowledge', async () => {
			const query = await vscode.window.showInputBox({
				prompt: 'Search AIKOS knowledge base',
				placeHolder: 'Enter your search query...',
			});
			if (!query) {
				return;
			}

			await vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /search ${query}`,
			});
		}));

		// ── Ask ────────────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.askQuestion', async () => {
			const query = await vscode.window.showInputBox({
				prompt: 'Ask AIKOS a question',
				placeHolder: 'What would you like to know?',
			});
			if (!query) {
				return;
			}

			await vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /ask ${query}`,
			});
		}));

		// ── Submit Task ────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.submitTask', async () => {
			const description = await vscode.window.showInputBox({
				prompt: 'Describe the task for AIKOS agent',
				placeHolder: 'e.g., Research authentication patterns in our codebase',
			});
			if (!description) {
				return;
			}

			const type = await vscode.window.showQuickPick(
				['research', 'code', 'review', 'test', 'fix'],
				{ placeHolder: 'Select task type' },
			);

			try {
				const task = await this.apiClient.submitTask({ description, type: type as any });
				vscode.window.showInformationMessage(`Task submitted: ${task.id} (${task.status})`);
			} catch (e) {
				vscode.window.showErrorMessage(`Failed to submit task: ${e instanceof Error ? e.message : String(e)}`);
			}
		}));

		// ── Approve / Reject ───────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.approveAction', async (id?: string) => {
			if (!id) {
				const approvals = await this.apiClient.getPendingApprovals();
				if (!approvals.length) {
					vscode.window.showInformationMessage('No pending approvals.');
					return;
				}
				const pick = await vscode.window.showQuickPick(
					approvals.map(a => ({
						label: `[${a.riskLevel}] ${a.actionType}`,
						description: a.actionDetail ?? '',
						detail: `Expires: ${a.expiresAt}`,
						id: a.id,
					})),
					{ placeHolder: 'Select action to approve' },
				);
				if (!pick) {
					return;
				}
				id = pick.id;
			}
			await this.apiClient.approveAction(id);
			vscode.window.showInformationMessage(`Approved: ${id}`);
		}));

		this._register(vscode.commands.registerCommand('aikos.rejectAction', async (id?: string) => {
			if (!id) {
				const approvals = await this.apiClient.getPendingApprovals();
				if (!approvals.length) {
					vscode.window.showInformationMessage('No pending approvals.');
					return;
				}
				const pick = await vscode.window.showQuickPick(
					approvals.map(a => ({
						label: `[${a.riskLevel}] ${a.actionType}`,
						description: a.actionDetail ?? '',
						id: a.id,
					})),
					{ placeHolder: 'Select action to reject' },
				);
				if (!pick) {
					return;
				}
				id = pick.id;
			}

			const reason = await vscode.window.showInputBox({
				prompt: 'Rejection reason (optional)',
			});
			await this.apiClient.rejectAction(id, reason || undefined);
			vscode.window.showInformationMessage(`Rejected: ${id}`);
		}));

		// ── NL2SQL ─────────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.queryDatabase', async () => {
			const query = await vscode.window.showInputBox({
				prompt: 'Natural language database query',
				placeHolder: 'e.g., Show top 10 collections by document count',
			});
			if (!query) {
				return;
			}

			await vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /sql ${query}`,
			});
		}));

		// ── Refresh ────────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.refreshApprovals', () => {
			vscode.commands.executeCommand('aikos.approvalsView.refresh');
		}));

		this._register(vscode.commands.registerCommand('aikos.refreshCollections', () => {
			vscode.commands.executeCommand('aikos.collectionsView.refresh');
		}));

		// ── Open Chat ──────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.openChat', () => {
			vscode.commands.executeCommand('workbench.action.chat.open', { query: '@aikos ' });
		}));

		// ── Configure ──────────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.configure', () => {
			vscode.commands.executeCommand('workbench.action.openSettings', 'aikos');
		}));

		// ── Editor Context Menu ────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.explainSelection', () => {
			const editor = vscode.window.activeTextEditor;
			if (!editor) {
				return;
			}
			const selection = editor.document.getText(editor.selection);
			if (!selection) {
				return;
			}
			vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /ask Explain this code with knowledge context:\n\`\`\`${editor.document.languageId}\n${selection}\n\`\`\``,
			});
		}));

		this._register(vscode.commands.registerCommand('aikos.reviewSelection', () => {
			const editor = vscode.window.activeTextEditor;
			if (!editor) {
				return;
			}
			const selection = editor.document.getText(editor.selection);
			if (!selection) {
				return;
			}
			vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /ask Review this code for issues, best practices, and security:\n\`\`\`${editor.document.languageId}\n${selection}\n\`\`\``,
			});
		}));

		this._register(vscode.commands.registerCommand('aikos.testSelection', () => {
			const editor = vscode.window.activeTextEditor;
			if (!editor) {
				return;
			}
			const selection = editor.document.getText(editor.selection);
			if (!selection) {
				return;
			}
			vscode.commands.executeCommand('workbench.action.chat.open', {
				query: `@aikos /ask Generate comprehensive tests for this code:\n\`\`\`${editor.document.languageId}\n${selection}\n\`\`\``,
			});
		}));

		// ── Test Connection ────────────────────────────────────────────────
		this._register(vscode.commands.registerCommand('aikos.testConnection', async () => {
			const config = this.aikosService.config;
			const results: string[] = [];

			// Test API
			try {
				const health = await this.aikosService.healthCheck();
				if (health) {
					results.push(`\u2705 API (${config.apiUrl}): ${health.status}`);
					for (const [svc, ok] of Object.entries(health.services)) {
						results.push(`  ${ok ? '\u2705' : '\u274c'} ${svc}`);
					}
				} else {
					results.push(`\u274c API (${config.apiUrl}): unreachable`);
				}
			} catch {
				results.push(`\u274c API (${config.apiUrl}): connection failed`);
			}

			// Test Agent Service
			try {
				const resp = await fetch(`${config.agentServiceUrl}/health`, {
					signal: AbortSignal.timeout(5000),
				});
				results.push(`${resp.ok ? '\u2705' : '\u274c'} Agent Service (${config.agentServiceUrl}): ${resp.status}`);
			} catch {
				results.push(`\u274c Agent Service (${config.agentServiceUrl}): unreachable`);
			}

			// Test MCP Server
			try {
				const resp = await fetch(`${config.mcpServerUrl}/health`, {
					signal: AbortSignal.timeout(5000),
				});
				results.push(`${resp.ok ? '\u2705' : '\u274c'} MCP Server (${config.mcpServerUrl}): ${resp.status}`);
			} catch {
				results.push(`\u274c MCP Server (${config.mcpServerUrl}): unreachable`);
			}

			const doc = await vscode.workspace.openTextDocument({
				content: `AIKOS Connection Test\n${'='.repeat(40)}\n\n${results.join('\n')}\n`,
				language: 'text',
			});
			await vscode.window.showTextDocument(doc);
		}));

		this.logService.info('[AIKOS] Registered 16 commands.');
	}
}
