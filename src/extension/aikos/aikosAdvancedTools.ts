/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Advanced Tools (Knowledge Graph, Cost Tracking)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';
import { IFetcherService } from '../../platform/networking/common/fetcherService';

// ── Knowledge Graph Tool ───────────────────────────────────────────────────

interface IKnowledgeGraphNode {
	id: string;
	label: string;
	type: string;
	properties?: Record<string, unknown>;
}

interface IKnowledgeGraphEdge {
	source: string;
	target: string;
	relation: string;
	weight?: number;
}

interface IKnowledgeGraphResult {
	nodes: IKnowledgeGraphNode[];
	edges: IKnowledgeGraphEdge[];
	summary?: string;
}

class KnowledgeGraphSearchTool implements vscode.LanguageModelTool<{
	query: string;
	entityType?: string;
	maxDepth?: number;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			query: string;
			entityType?: string;
			maxDepth?: number;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;

		const params = new URLSearchParams({
			query: options.input.query,
			...(options.input.entityType && { entityType: options.input.entityType }),
			...(options.input.maxDepth && { maxDepth: String(options.input.maxDepth) }),
		});

		const response = await this.fetcherService.fetch(
			`${baseUrl}/knowledge-graph/search?${params}`,
			{ callSite: 'aikos-kg', method: 'GET', timeout: 30_000 },
		);

		const data = await response.json() as { data: IKnowledgeGraphResult };
		const result = data.data;

		const output = [
			`Knowledge Graph: ${result.nodes.length} nodes, ${result.edges.length} edges`,
			result.summary ? `\nSummary: ${result.summary}` : '',
			'\nNodes:',
			...result.nodes.map(n => `  - [${n.type}] ${n.label} (${n.id})`),
			'\nRelations:',
			...result.edges.map(e => `  - ${e.source} -[${e.relation}]-> ${e.target}`),
		].join('\n');

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(output),
		]);
	}
}

// ── Cost Tracking Tool ─────────────────────────────────────────────────────

interface ICostSummary {
	daily: { date: string; cost: number; queries: number }[];
	totalCost: number;
	totalQueries: number;
	budgetLimit: number;
	budgetRemaining: number;
	topModels: { model: string; cost: number; calls: number }[];
}

class CostTrackingTool implements vscode.LanguageModelTool<{
	period?: string;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{ period?: string }>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const period = options.input.period ?? '7d';

		const response = await this.fetcherService.fetch(
			`${baseUrl}/metrics/costs?period=${period}`,
			{ callSite: 'aikos-cost', method: 'GET', timeout: 15_000 },
		);

		const data = await response.json() as { data: ICostSummary };
		const summary = data.data;

		const output = [
			`Cost Summary (${period}):`,
			`  Total: $${summary.totalCost.toFixed(4)}`,
			`  Queries: ${summary.totalQueries}`,
			`  Budget: $${summary.budgetRemaining.toFixed(2)} / $${summary.budgetLimit.toFixed(2)} remaining`,
			'',
			'Daily breakdown:',
			...summary.daily.map(d => `  ${d.date}: $${d.cost.toFixed(4)} (${d.queries} queries)`),
			'',
			'Top models by cost:',
			...summary.topModels.map(m => `  ${m.model}: $${m.cost.toFixed(4)} (${m.calls} calls)`),
		].join('\n');

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(output),
		]);
	}
}

// ── Auto-Labeling Tool ────────────────────────────────────────────────────

class AutoLabelDatasetTool implements vscode.LanguageModelTool<{
	datasetId: string;
	labelType: string;
	categories?: string[];
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			datasetId: string;
			labelType: string;
			categories?: string[];
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const { datasetId, labelType, categories } = options.input;

		const response = await this.fetcherService.fetch(
			`${baseUrl}/datasets/${datasetId}/auto-label`,
			{
				callSite: 'aikos-auto-label',
				method: 'POST',
				timeout: 60_000,
				body: JSON.stringify({ labelType, categories }),
				headers: { 'Content-Type': 'application/json' },
			},
		);

		const data = await response.json();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(data, null, 2)),
		]);
	}
}

// ── Synthetic Data Tool ───────────────────────────────────────────────────

class GenerateSyntheticDataTool implements vscode.LanguageModelTool<{
	datasetId: string;
	strategy: string;
	count?: number;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			datasetId: string;
			strategy: string;
			count?: number;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const { datasetId, strategy, count } = options.input;

		const response = await this.fetcherService.fetch(
			`${baseUrl}/datasets/${datasetId}/generate-synthetic`,
			{
				callSite: 'aikos-synthetic-data',
				method: 'POST',
				timeout: 60_000,
				body: JSON.stringify({ strategy, count }),
				headers: { 'Content-Type': 'application/json' },
			},
		);

		const data = await response.json();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(data, null, 2)),
		]);
	}
}

// ── HuggingFace Hub Tool ──────────────────────────────────────────────────

class PushToHuggingFaceTool implements vscode.LanguageModelTool<{
	type: string;
	id: string;
	repoId: string;
	private?: boolean;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			type: string;
			id: string;
			repoId: string;
			private?: boolean;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const { type, id, repoId } = options.input;
		const isPrivate = options.input.private ?? false;

		const endpoint = type === 'dataset'
			? `${baseUrl}/huggingface/datasets/push`
			: `${baseUrl}/huggingface/models/push`;

		const body = type === 'dataset'
			? { datasetId: id, repoId, private: isPrivate }
			: { modelId: id, repoId, private: isPrivate };

		const response = await this.fetcherService.fetch(endpoint, {
			callSite: 'aikos-hf-push',
			method: 'POST',
			timeout: 120_000,
			body: JSON.stringify(body),
			headers: { 'Content-Type': 'application/json' },
		});

		const data = await response.json();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(data, null, 2)),
		]);
	}
}

// ── Pipeline Tool ─────────────────────────────────────────────────────────

class RunPipelineTool implements vscode.LanguageModelTool<{
	templateId: string;
	datasetId: string;
	preset?: string;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			templateId: string;
			datasetId: string;
			preset?: string;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const { templateId, datasetId, preset } = options.input;

		const response = await this.fetcherService.fetch(
			`${baseUrl}/training/pipelines`,
			{
				callSite: 'aikos-pipeline',
				method: 'POST',
				timeout: 30_000,
				body: JSON.stringify({
					templateId,
					datasetId,
					trainConfig: preset ? { preset, name: `pipeline-${templateId}` } : undefined,
				}),
				headers: { 'Content-Type': 'application/json' },
			},
		);

		const data = await response.json();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(data, null, 2)),
		]);
	}
}

// ── Model Inference Tool ──────────────────────────────────────────────────

class ModelInferenceTool implements vscode.LanguageModelTool<{
	modelId: string;
	prompt: string;
	temperature?: number;
	maxTokens?: number;
}> {
	constructor(
		private readonly fetcherService: IFetcherService,
		private readonly aikosService: IAikosService,
	) {}

	async invoke(
		options: vscode.LanguageModelToolInvocationOptions<{
			modelId: string;
			prompt: string;
			temperature?: number;
			maxTokens?: number;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		const baseUrl = this.aikosService.config.apiUrl;
		const { modelId, prompt, temperature, maxTokens } = options.input;

		const response = await this.fetcherService.fetch(
			`${baseUrl}/training/models/${modelId}/infer`,
			{
				callSite: 'aikos-inference',
				method: 'POST',
				timeout: 60_000,
				body: JSON.stringify({ prompt, temperature, maxTokens }),
				headers: { 'Content-Type': 'application/json' },
			},
		);

		const data = await response.json();
		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(JSON.stringify(data, null, 2)),
		]);
	}
}

// ── Registration ───────────────────────────────────────────────────────────

export class AikosAdvancedToolsContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-advanced-tools';

	constructor(
		@IAikosApiClient _apiClient: IAikosApiClient,
		@IAikosService private readonly aikosService: IAikosService,
		@IFetcherService private readonly fetcherService: IFetcherService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Knowledge Graph search
		this._register(
			vscode.lm.registerTool('copilot_aikos_knowledgeGraphSearch', new KnowledgeGraphSearchTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Cost tracking
		this._register(
			vscode.lm.registerTool('copilot_aikos_costTracking', new CostTrackingTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Auto-label dataset
		this._register(
			vscode.lm.registerTool('copilot_aikos_autoLabelDataset', new AutoLabelDatasetTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Generate synthetic data
		this._register(
			vscode.lm.registerTool('copilot_aikos_generateSyntheticData', new GenerateSyntheticDataTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Push to HuggingFace Hub
		this._register(
			vscode.lm.registerTool('copilot_aikos_pushToHuggingFace', new PushToHuggingFaceTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Run training pipeline
		this._register(
			vscode.lm.registerTool('copilot_aikos_runPipeline', new RunPipelineTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		// Model inference
		this._register(
			vscode.lm.registerTool('copilot_aikos_testModelInference', new ModelInferenceTool(
				this.fetcherService,
				this.aikosService,
			)),
		);

		this.logService.info('[AIKOS] Advanced tools registered (Knowledge Graph, Cost Tracking, Auto-Label, Synthetic Data, HuggingFace, Pipeline, Inference).');
	}
}
