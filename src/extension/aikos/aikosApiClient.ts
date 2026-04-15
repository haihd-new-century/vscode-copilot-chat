/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — API Client (wraps IFetcherService)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '../../platform/log/common/logService';
import { IFetcherService } from '../../platform/networking/common/fetcherService';
import { createServiceIdentifier } from '../../util/common/services';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IAikosService } from '../../platform/aikos/aikosService';
import {
	IAikosApiResponse,
	IAikosSearchRequest,
	IAikosSearchResult,
	IAikosAgentRequest,
	IAikosAgentResponse,
	IAikosTask,
	IAikosTaskSubmit,
	IAikosApproval,
	IAikosCollection,
	IAikosNL2SQLResponse,
	IAikosMetrics,
	IAikosUnitySession,
	IAikosUnityInvokeRequest,
	IAikosUnitySchemaBundle,
} from '../../platform/aikos/aikosTypes';

export const IAikosApiClient = createServiceIdentifier<IAikosApiClient>('IAikosApiClient');

export interface IAikosApiClient {
	readonly _serviceBrand: undefined;

	// Search / RAG
	search(request: IAikosSearchRequest): Promise<IAikosSearchResult[]>;

	// Agent
	agentQuery(request: IAikosAgentRequest): Promise<IAikosAgentResponse>;

	// Tasks
	getTasks(): Promise<IAikosTask[]>;
	getTask(id: string): Promise<IAikosTask | undefined>;
	submitTask(task: IAikosTaskSubmit): Promise<IAikosTask>;
	cancelTask(id: string): Promise<void>;

	// Approvals
	getPendingApprovals(): Promise<IAikosApproval[]>;
	approveAction(id: string): Promise<void>;
	rejectAction(id: string, reason?: string): Promise<void>;

	// Collections
	getCollections(): Promise<IAikosCollection[]>;

	// NL2SQL
	nl2sql(query: string): Promise<IAikosNL2SQLResponse>;

	// Metrics
	getMetrics(): Promise<IAikosMetrics>;

	// Unity MCP Bridge (Plan-10)
	listUnitySessions(): Promise<IAikosUnitySession[]>;
	getUnitySchema(unityVersion?: string): Promise<IAikosUnitySchemaBundle>;
	invokeUnity<T = unknown>(sessionId: string, request: IAikosUnityInvokeRequest): Promise<T>;
}

export class AikosApiClient extends Disposable implements IAikosApiClient {
	declare readonly _serviceBrand: undefined;

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IFetcherService private readonly fetcherService: IFetcherService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	// ── Private helpers ────────────────────────────────────────────────────

	private get _baseUrl(): string {
		return this.aikosService.config.apiUrl;
	}

	private get _agentUrl(): string {
		return this.aikosService.config.agentServiceUrl;
	}

	private _ensureAvailable(): void {
		if (!this.aikosService.config.enabled) {
			throw new AikosOfflineError('AIKOS is disabled. Enable it in Settings > AIKOS.');
		}
	}

	private async _get<T>(path: string, base?: string): Promise<T> {
		this._ensureAvailable();
		const url = `${base ?? this._baseUrl}${path}`;
		this.logService.debug(`[AIKOS] GET ${url}`);

		try {
			const response = await this.fetcherService.fetch(url, {
				callSite: 'aikos-api',
				method: 'GET',
				timeout: 15_000,
			});

			const json = await response.json() as IAikosApiResponse<T>;
			return json.data;
		} catch (e) {
			throw this._wrapError(e, 'GET', path);
		}
	}

	private async _post<T>(path: string, body: unknown, base?: string): Promise<T> {
		this._ensureAvailable();
		const url = `${base ?? this._baseUrl}${path}`;
		this.logService.debug(`[AIKOS] POST ${url}`);

		try {
			const response = await this.fetcherService.fetch(url, {
				callSite: 'aikos-api',
				method: 'POST',
				json: body,
				timeout: 60_000,
			});

			const json = await response.json() as IAikosApiResponse<T>;
			return json.data;
		} catch (e) {
			throw this._wrapError(e, 'POST', path);
		}
	}

	private async _put<T>(path: string, body?: unknown): Promise<T> {
		this._ensureAvailable();
		const url = `${this._baseUrl}${path}`;
		this.logService.debug(`[AIKOS] PUT ${url}`);

		try {
			const response = await this.fetcherService.fetch(url, {
				callSite: 'aikos-api',
				method: 'PUT',
				json: body,
				timeout: 15_000,
			});

			const json = await response.json() as IAikosApiResponse<T>;
			return json.data;
		} catch (e) {
			throw this._wrapError(e, 'PUT', path);
		}
	}

	private _wrapError(e: unknown, method: string, path: string): Error {
		const original = e instanceof Error ? e.message : String(e);
		this.logService.error(`[AIKOS] ${method} ${path} failed: ${original}`);

		if (this.fetcherService.isInternetDisconnectedError(e)) {
			return new AikosOfflineError('No internet connection. Check your network.');
		}
		if (this.fetcherService.isAbortError(e)) {
			return new AikosOfflineError('Request timed out. AIKOS server may be slow or unreachable.');
		}
		if (original.includes('ECONNREFUSED') || original.includes('ENOTFOUND')) {
			return new AikosOfflineError(`Cannot connect to AIKOS at ${this._baseUrl}. Is the server running?`);
		}
		return new Error(`AIKOS API error: ${original}`);
	}

	// ── Search / RAG ───────────────────────────────────────────────────────

	async search(request: IAikosSearchRequest): Promise<IAikosSearchResult[]> {
		return this._post<IAikosSearchResult[]>('/search/query', request);
	}

	// ── Agent ──────────────────────────────────────────────────────────────

	async agentQuery(request: IAikosAgentRequest): Promise<IAikosAgentResponse> {
		return this._post<IAikosAgentResponse>('/agent/query', request, this._agentUrl);
	}

	// ── Tasks ──────────────────────────────────────────────────────────────

	async getTasks(): Promise<IAikosTask[]> {
		return this._get<IAikosTask[]>('/tasks');
	}

	async getTask(id: string): Promise<IAikosTask | undefined> {
		try {
			return await this._get<IAikosTask>(`/tasks/${id}`);
		} catch {
			return undefined;
		}
	}

	async submitTask(task: IAikosTaskSubmit): Promise<IAikosTask> {
		return this._post<IAikosTask>('/tasks', task);
	}

	async cancelTask(id: string): Promise<void> {
		await this._put<void>(`/tasks/${id}/cancel`);
	}

	// ── Approvals ──────────────────────────────────────────────────────────

	async getPendingApprovals(): Promise<IAikosApproval[]> {
		return this._get<IAikosApproval[]>('/approvals?status=PENDING');
	}

	async approveAction(id: string): Promise<void> {
		await this._put<void>(`/approvals/${id}/approve`);
	}

	async rejectAction(id: string, reason?: string): Promise<void> {
		await this._put<void>(`/approvals/${id}/reject`, reason ? { reason } : undefined);
	}

	// ── Collections ────────────────────────────────────────────────────────

	async getCollections(): Promise<IAikosCollection[]> {
		return this._get<IAikosCollection[]>('/collections');
	}

	// ── NL2SQL ─────────────────────────────────────────────────────────────

	async nl2sql(query: string): Promise<IAikosNL2SQLResponse> {
		return this._post<IAikosNL2SQLResponse>('/nl2sql/query', { query });
	}

	// ── Metrics ────────────────────────────────────────────────────────────

	async getMetrics(): Promise<IAikosMetrics> {
		return this._get<IAikosMetrics>('/metrics/dashboard');
	}

	// ── Unity MCP Bridge (Plan-10) ─────────────────────────────────────────

	async listUnitySessions(): Promise<IAikosUnitySession[]> {
		try {
			const rows = await this._get<IAikosUnitySession[] | { sessions: IAikosUnitySession[] }>('/unity/sessions');
			if (Array.isArray(rows)) return rows;
			if (rows && Array.isArray((rows as { sessions?: IAikosUnitySession[] }).sessions)) {
				return (rows as { sessions: IAikosUnitySession[] }).sessions;
			}
			return [];
		} catch {
			return [];
		}
	}

	async getUnitySchema(unityVersion?: string): Promise<IAikosUnitySchemaBundle> {
		const qs = unityVersion ? `?unityVersion=${encodeURIComponent(unityVersion)}` : '';
		return this._get<IAikosUnitySchemaBundle>(`/unity/tools/schema${qs}`);
	}

	async invokeUnity<T = unknown>(sessionId: string, request: IAikosUnityInvokeRequest): Promise<T> {
		return this._post<T>(`/unity/sessions/${sessionId}/invoke`, request);
	}
}

// ── Error Types ────────────────────────────────────────────────────────────

export class AikosOfflineError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'AikosOfflineError';
	}
}
