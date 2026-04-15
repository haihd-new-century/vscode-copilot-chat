/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — RAG Context Injector
 *  Automatically enriches Copilot prompts with relevant AIKOS knowledge context.
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';
import { IAikosSearchResult } from '../../platform/aikos/aikosTypes';

/**
 * Registers a chat participant request handler that injects RAG context
 * into prompts when the active file or selection relates to indexed knowledge.
 *
 * This works by providing a tool that Copilot can optionally call to fetch
 * relevant context before answering.
 */
export class AikosRagInjector extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-rag-injector';

	private _contextCache = new Map<string, { results: IAikosSearchResult[]; timestamp: number }>();
	private readonly _cacheTtlMs = 60_000; // 1 minute cache

	constructor(
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@IAikosService private readonly aikosService: IAikosService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Register the RAG context tool that Copilot can call
		this._register(
			vscode.lm.registerTool<{ query?: string; filePath?: string; selection?: string }>('copilot_aikos_getRelevantContext', {
				invoke: (options, token) => this._handleGetContext(options, token),
			}),
		);

		this.logService.info('[AIKOS] RAG context injector registered.');
	}

	private async _handleGetContext(
		options: vscode.LanguageModelToolInvocationOptions<{
			query?: string;
			filePath?: string;
			selection?: string;
		}>,
		_token: vscode.CancellationToken,
	): Promise<vscode.LanguageModelToolResult> {
		if (!this.aikosService.isAvailable()) {
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart('AIKOS knowledge base is not available.'),
			]);
		}

		const { query, filePath, selection } = options.input;

		// Build search query from available context
		let searchQuery = query ?? '';
		if (selection) {
			searchQuery = selection.slice(0, 500); // Limit selection length
		} else if (filePath && !searchQuery) {
			searchQuery = filePath.split('/').pop() ?? filePath;
		}

		if (!searchQuery) {
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart('No context query provided.'),
			]);
		}

		// Check cache
		const cacheKey = searchQuery.slice(0, 100);
		const cached = this._contextCache.get(cacheKey);
		if (cached && Date.now() - cached.timestamp < this._cacheTtlMs) {
			return this._formatResults(cached.results);
		}

		try {
			const results = await this.apiClient.search({
				query: searchQuery,
				collectionId: this.aikosService.config.defaultCollection || undefined,
				topK: 3,
				mode: 'hybrid',
			});

			// Update cache
			this._contextCache.set(cacheKey, { results, timestamp: Date.now() });

			// Evict old cache entries
			if (this._contextCache.size > 50) {
				const oldest = [...this._contextCache.entries()]
					.sort((a, b) => a[1].timestamp - b[1].timestamp)
					.slice(0, 10);
				for (const [key] of oldest) {
					this._contextCache.delete(key);
				}
			}

			return this._formatResults(results);
		} catch (e) {
			this.logService.debug(`[AIKOS] RAG context fetch failed: ${String(e)}`);
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart('Could not fetch AIKOS context.'),
			]);
		}
	}

	private _formatResults(results: IAikosSearchResult[]): vscode.LanguageModelToolResult {
		if (!results.length) {
			return new vscode.LanguageModelToolResult([
				new vscode.LanguageModelTextPart('No relevant knowledge found in AIKOS.'),
			]);
		}

		const contextText = results.map((r, i) => {
			const header = `[Source ${i + 1}: ${r.documentName}${r.pageNumber ? ` p.${r.pageNumber}` : ''} (${(r.score * 100).toFixed(0)}% match)]`;
			return `${header}\n${r.content}`;
		}).join('\n\n---\n\n');

		return new vscode.LanguageModelToolResult([
			new vscode.LanguageModelTextPart(
				`AIKOS Knowledge Context (${results.length} sources):\n\n${contextText}`,
			),
		]);
	}
}
