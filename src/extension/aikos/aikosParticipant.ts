/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — @aikos Chat Participant
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient, AikosOfflineError } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';

const PARTICIPANT_ID = 'aikos.participant';

interface IAikosChatResult extends vscode.ChatResult {
	metadata?: {
		sources?: Array<{ documentName: string; score: number; pageNumber?: number }>;
		faithfulness?: number;
		cost?: number;
	};
}

export class AikosParticipant extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-participant';

	private _participant: vscode.ChatParticipant | undefined;

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this._registerParticipant();
	}

	private _registerParticipant(): void {
		this._participant = vscode.chat.createChatParticipant(
			PARTICIPANT_ID,
			(request, context, stream, token) => this._handleRequest(request, context, stream, token),
		);

		this._participant.iconPath = new vscode.ThemeIcon('database');
		this._participant.followupProvider = { provideFollowups: (result) => this._provideFollowups(result) };

		this._register(this._participant);
	}

	private async _handleRequest(
		request: vscode.ChatRequest,
		_context: vscode.ChatContext,
		stream: vscode.ChatResponseStream,
		token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		// Check connection
		if (!this.aikosService.isAvailable()) {
			stream.markdown('**AIKOS is not connected.** Please check that the AIKOS API server is running.\n\n');
			stream.markdown(`Connection state: \`${this.aikosService.connectionState}\`\n`);
			stream.markdown(`API URL: \`${this.aikosService.config.apiUrl}\`\n`);
			return {};
		}

		const command = request.command;

		try {
			switch (command) {
				case 'search':
					return this._handleSearch(request, stream, token);
				case 'ask':
					return this._handleAsk(request, stream, token);
				case 'task':
					return this._handleTask(request, stream, token);
				case 'sql':
					return this._handleSql(request, stream, token);
				case 'status':
					return this._handleStatus(stream);
				default:
					return this._handleDefault(request, stream, token);
			}
		} catch (e) {
			this.logService.error('[AIKOS] Participant error:', String(e));
			if (e instanceof AikosOfflineError) {
				stream.markdown(`\n\n**AIKOS Offline:** ${e.message}\n\n`);
				stream.markdown('Run `AIKOS: Test Connection` to diagnose, or check `AIKOS: Configure` for settings.\n');
			} else {
				stream.markdown(`\n\n**Error:** ${e instanceof Error ? e.message : String(e)}`);
			}
			return {};
		}
	}

	// ── /search — RAG search ──────────────────────────────────────────────

	private async _handleSearch(
		request: vscode.ChatRequest,
		stream: vscode.ChatResponseStream,
		_token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		const query = request.prompt;
		if (!query) {
			stream.markdown('Please provide a search query. Example: `@aikos /search how to configure auth`');
			return {};
		}

		stream.progress('Searching knowledge base...');

		const results = await this.apiClient.search({
			query,
			collectionId: this.aikosService.config.defaultCollection || undefined,
			topK: 5,
			mode: 'hybrid',
		});

		if (!results.length) {
			stream.markdown('No results found for your query.');
			return {};
		}

		stream.markdown(`### Search Results (${results.length} matches)\n\n`);

		for (const result of results) {
			const score = (result.score * 100).toFixed(1);
			stream.markdown(`**${result.documentName}**`);
			if (result.pageNumber) {
				stream.markdown(` (page ${result.pageNumber})`);
			}
			stream.markdown(` — ${score}% match\n`);
			stream.markdown(`> ${result.content.slice(0, 300)}${result.content.length > 300 ? '...' : ''}\n\n`);
		}

		return {
			metadata: {
				sources: results.map(r => ({
					documentName: r.documentName,
					score: r.score,
					pageNumber: r.pageNumber,
				})),
			},
		};
	}

	// ── /ask — Agent query with reasoning ─────────────────────────────────

	private async _handleAsk(
		request: vscode.ChatRequest,
		stream: vscode.ChatResponseStream,
		_token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		const query = request.prompt;
		if (!query) {
			stream.markdown('Please provide a question. Example: `@aikos /ask what are the rate limits for our API?`');
			return {};
		}

		stream.progress('Querying AIKOS agent...');

		const response = await this.apiClient.agentQuery({
			query,
			collectionId: this.aikosService.config.defaultCollection || undefined,
			enableReasoning: true,
			enableSelfRag: true,
		});

		// Show answer
		stream.markdown(response.answer);

		// Show sources
		if (response.sources.length > 0) {
			stream.markdown('\n\n---\n**Sources:**\n');
			for (const source of response.sources) {
				stream.markdown(`- ${source.documentName} (${(source.score * 100).toFixed(0)}%)\n`);
			}
		}

		// Show agent steps if available
		if (response.agentSteps?.length) {
			stream.markdown('\n\n<details><summary>Agent Steps</summary>\n\n');
			for (const step of response.agentSteps) {
				stream.markdown(`- **${step.agent}**: ${step.action}`);
				if (step.duration_ms) {
					stream.markdown(` (${step.duration_ms}ms)`);
				}
				stream.markdown('\n');
			}
			stream.markdown('\n</details>\n');
		}

		return {
			metadata: {
				sources: response.sources.map(s => ({
					documentName: s.documentName,
					score: s.score,
				})),
				faithfulness: response.faithfulness,
				cost: response.cost,
			},
		};
	}

	// ── /task — Submit task to agent ──────────────────────────────────────

	private async _handleTask(
		request: vscode.ChatRequest,
		stream: vscode.ChatResponseStream,
		_token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		const description = request.prompt;
		if (!description) {
			stream.markdown('Please describe the task. Example: `@aikos /task research authentication best practices`');
			return {};
		}

		stream.progress('Submitting task...');

		const task = await this.apiClient.submitTask({ description });

		stream.markdown(`### Task Submitted\n\n`);
		stream.markdown(`- **ID:** \`${task.id}\`\n`);
		stream.markdown(`- **Type:** ${task.type}\n`);
		stream.markdown(`- **Status:** ${task.status}\n`);
		stream.markdown(`\nUse \`@aikos /status\` to check progress.\n`);

		return {};
	}

	// ── /sql — Natural language to SQL ────────────────────────────────────

	private async _handleSql(
		request: vscode.ChatRequest,
		stream: vscode.ChatResponseStream,
		_token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		const query = request.prompt;
		if (!query) {
			stream.markdown('Please describe your query. Example: `@aikos /sql show top 10 users by document count`');
			return {};
		}

		stream.progress('Generating SQL...');

		const result = await this.apiClient.nl2sql(query);

		stream.markdown('```sql\n' + result.sql + '\n```\n\n');

		if (result.explanation) {
			stream.markdown(`**Explanation:** ${result.explanation}\n\n`);
		}

		if (result.result && result.result.length > 0) {
			stream.markdown(`**Results** (${result.rowCount ?? result.result.length} rows):\n\n`);

			// Render as markdown table
			const columns = Object.keys(result.result[0]);
			stream.markdown('| ' + columns.join(' | ') + ' |\n');
			stream.markdown('| ' + columns.map(() => '---').join(' | ') + ' |\n');
			for (const row of result.result.slice(0, 20)) {
				stream.markdown('| ' + columns.map(c => String(row[c] ?? '')).join(' | ') + ' |\n');
			}

			if (result.result.length > 20) {
				stream.markdown(`\n_...and ${result.result.length - 20} more rows_\n`);
			}
		}

		return {};
	}

	// ── /status — System status ──────────────────────────────────────────

	private async _handleStatus(stream: vscode.ChatResponseStream): Promise<IAikosChatResult> {
		stream.progress('Checking AIKOS status...');

		const [health, metrics, tasks, approvals] = await Promise.all([
			this.aikosService.healthCheck(),
			this.apiClient.getMetrics().catch(() => undefined),
			this.apiClient.getTasks().catch(() => []),
			this.apiClient.getPendingApprovals().catch(() => []),
		]);

		stream.markdown('### AIKOS Status\n\n');

		if (health) {
			const statusIcon = health.status === 'ok' ? '\u2705' : health.status === 'degraded' ? '\u26a0\ufe0f' : '\u274c';
			stream.markdown(`**Health:** ${statusIcon} ${health.status}${health.version ? ` (v${health.version})` : ''}\n\n`);

			stream.markdown('| Service | Status |\n| --- | --- |\n');
			for (const [name, ok] of Object.entries(health.services)) {
				stream.markdown(`| ${name} | ${ok ? '\u2705' : '\u274c'} |\n`);
			}
			stream.markdown('\n');
		}

		if (metrics) {
			stream.markdown(`**Metrics:** ${metrics.collections} collections, ${metrics.documents} docs, ${metrics.chunks} chunks\n`);
			stream.markdown(`**Performance:** avg ${metrics.avgLatencyMs}ms, p95 ${metrics.p95LatencyMs}ms\n`);
			stream.markdown(`**Budget:** $${metrics.dailyCostUsd.toFixed(2)}/day, $${metrics.budgetRemainingUsd.toFixed(2)} remaining\n\n`);
		}

		const activeTasks = tasks.filter(t => t.status === 'running' || t.status === 'pending');
		if (activeTasks.length > 0) {
			stream.markdown(`**Active Tasks:** ${activeTasks.length}\n`);
			for (const task of activeTasks) {
				stream.markdown(`- \`${task.id}\` ${task.description} (${task.status})\n`);
			}
			stream.markdown('\n');
		}

		if (approvals.length > 0) {
			stream.markdown(`**Pending Approvals:** ${approvals.length}\n`);
			for (const approval of approvals) {
				stream.markdown(`- \`${approval.id}\` ${approval.actionType} [${approval.riskLevel}]\n`);
			}
		}

		return {};
	}

	// ── Default handler (no command) ──────────────────────────────────────

	private async _handleDefault(
		request: vscode.ChatRequest,
		stream: vscode.ChatResponseStream,
		token: vscode.CancellationToken,
	): Promise<IAikosChatResult> {
		// Default: treat as /ask
		return this._handleAsk(request, stream, token);
	}

	// ── Follow-ups ────────────────────────────────────────────────────────

	private _provideFollowups(result: IAikosChatResult): vscode.ChatFollowup[] {
		const followups: vscode.ChatFollowup[] = [];

		if (result.metadata?.sources?.length) {
			followups.push({
				prompt: 'Show me more details about these sources',
				label: 'More details',
				command: 'search',
			});
		}

		followups.push({
			prompt: '',
			label: 'Check AIKOS status',
			command: 'status',
		});

		return followups;
	}
}
