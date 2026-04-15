/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Language Model Tools (8 tools for Copilot agent mode)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';

// ── Tool Name Constants ────────────────────────────────────────────────────

function getAikosToolContributedName(name: string): string {
	return `copilot_aikos_${name}`;
}

// ── Tool Implementations ───────────────────────────────────────────────────

class SearchKnowledgeTool implements vscode.LanguageModelTool<{ query: string; collectionId?: string; topK?: number }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ query: string; collectionId?: string; topK?: number }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const results = await this.apiClient.search({
			query: options.input.query,
			collectionId: options.input.collectionId,
			topK: options.input.topK ?? 5,
			mode: 'hybrid',
		});

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(results, null, 2)),
		]);
	}
}

class AskKnowledgeTool implements vscode.LanguageModelTool<{ query: string; collectionId?: string }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ query: string; collectionId?: string }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const response = await this.apiClient.agentQuery({
			query: options.input.query,
			collectionId: options.input.collectionId,
			enableReasoning: true,
			enableSelfRag: true,
		});

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify({
				answer: response.answer,
				sources: response.sources.map(s => ({ document: s.documentName, score: s.score })),
				faithfulness: response.faithfulness,
			}, null, 2)),
		]);
	}
}

class SubmitTaskTool implements vscode.LanguageModelTool<{ description: string; type?: string }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ description: string; type?: string }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const task = await this.apiClient.submitTask({
			description: options.input.description,
			type: options.input.type as any,
		});

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(task, null, 2)),
		]);
	}
}

class GetTaskStatusTool implements vscode.LanguageModelTool<{ taskId: string }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ taskId: string }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const task = await this.apiClient.getTask(options.input.taskId);

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(task ? JSON.stringify(task, null, 2) : 'Task not found'),
		]);
	}
}

class GetApprovalsTool implements vscode.LanguageModelTool<Record<string, never>> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(_options: vscode.LanguageModelToolInvocationOptions<Record<string, never>>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const approvals = await this.apiClient.getPendingApprovals();

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(approvals, null, 2)),
		]);
	}
}

class ListCollectionsTool implements vscode.LanguageModelTool<Record<string, never>> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(_options: vscode.LanguageModelToolInvocationOptions<Record<string, never>>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const collections = await this.apiClient.getCollections();

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(collections, null, 2)),
		]);
	}
}

class QueryDatabaseTool implements vscode.LanguageModelTool<{ query: string }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ query: string }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const result = await this.apiClient.nl2sql(options.input.query);

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify({
				sql: result.sql,
				explanation: result.explanation,
				rowCount: result.rowCount,
				result: result.result?.slice(0, 50),
			}, null, 2)),
		]);
	}
}

class GetMetricsTool implements vscode.LanguageModelTool<Record<string, never>> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(_options: vscode.LanguageModelToolInvocationOptions<Record<string, never>>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const metrics = await this.apiClient.getMetrics();

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(metrics, null, 2)),
		]);
	}
}

// ── Unity MCP Bridge tools (Plan-10) ───────────────────────────────────────

class ListUnitySessionsTool implements vscode.LanguageModelTool<Record<string, never>> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(_options: vscode.LanguageModelToolInvocationOptions<Record<string, never>>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const sessions = await this.apiClient.listUnitySessions();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(sessions.map(s => ({
				id: s.id,
				project: s.projectName,
				unityVersion: s.unityVersion,
				platform: s.platform,
				status: s.status,
				isPlaying: s.isPlaying,
				isCompiling: s.isCompiling,
			})), null, 2)),
		]);
	}
}

class GetUnitySchemaTool implements vscode.LanguageModelTool<{ unityVersion?: string }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ unityVersion?: string }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const schema = await this.apiClient.getUnitySchema(options.input.unityVersion);
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify({
				unityVersion: schema.unityVersion,
				fingerprint: schema.fingerprint,
				toolCount: schema.tools.length,
				tools: schema.tools.map(t => ({ method: t.method, category: t.category, risk: t.risk, description: t.description })),
			}, null, 2)),
		]);
	}
}

class InvokeUnityTool implements vscode.LanguageModelTool<{ sessionId: string; method: string; params?: Record<string, unknown> }> {
	constructor(private readonly apiClient: IAikosApiClient) {}

	async invoke(options: vscode.LanguageModelToolInvocationOptions<{ sessionId: string; method: string; params?: Record<string, unknown> }>, _token: vscode.CancellationToken): Promise<vscode.LanguageModelToolResult> {
		const { sessionId, method, params } = options.input;
		if (!sessionId || !method) {
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart('Error: sessionId and method are required. Call listUnitySessions first.'),
			]);
		}
		try {
			const result = await this.apiClient.invokeUnity(sessionId, { method, params: params ?? {} });
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart(JSON.stringify(result, null, 2)),
			]);
		} catch (e) {
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart(`Unity invoke failed: ${(e as Error).message ?? e}`),
			]);
		}
	}

	async prepareInvocation(options: vscode.LanguageModelToolInvocationPrepareOptions<{ sessionId: string; method: string; params?: Record<string, unknown> }>, _token: vscode.CancellationToken): Promise<vscode.PreparedToolInvocation> {
		// Surface a confirmation for non-SAFE Unity ops so the user can cancel destructive scene/asset edits.
		const { method } = options.input;
		const destructive = /^(assets\.(write|delete|move|refresh)|scene\.(save|save_as|create|open)|menu\.execute|go\.|prefab\.|script\.recompile)/.test(method);
		return {
			invocationMessage: `Calling Unity tool \`${method}\``,
			confirmationMessages: destructive
				? {
					title: 'Confirm Unity action',
					message: new vscode.MarkdownString(`Allow Copilot to invoke **${method}** on the Unity Editor session?`),
				}
				: undefined,
		};
	}
}

// ── Registration ───────────────────────────────────────────────────────────

export class AikosToolsContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-tools';

	constructor(
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		this._registerTools();
		this.logService.info('[AIKOS] Registered 11 language model tools.');
	}

	private _registerTools(): void {
		const tools: Array<[string, vscode.LanguageModelTool<any>]> = [
			['searchKnowledge', new SearchKnowledgeTool(this.apiClient)],
			['askKnowledge', new AskKnowledgeTool(this.apiClient)],
			['submitTask', new SubmitTaskTool(this.apiClient)],
			['getTaskStatus', new GetTaskStatusTool(this.apiClient)],
			['getApprovals', new GetApprovalsTool(this.apiClient)],
			['listCollections', new ListCollectionsTool(this.apiClient)],
			['queryDatabase', new QueryDatabaseTool(this.apiClient)],
			['getMetrics', new GetMetricsTool(this.apiClient)],
			// Plan-10 — Unity MCP Bridge
			['listUnitySessions', new ListUnitySessionsTool(this.apiClient)],
			['getUnitySchema', new GetUnitySchemaTool(this.apiClient)],
			['invokeUnity', new InvokeUnityTool(this.apiClient)],
		];

		for (const [name, tool] of tools) {
			this._register(
				vscode.lm.registerTool(getAikosToolContributedName(name), tool),
			);
		}
	}
}
