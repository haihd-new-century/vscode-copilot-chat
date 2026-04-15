/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Knowledge OS Integration Types
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

// ── API Response Types ──────────────────────────────────────────────────────

export interface IAikosApiResponse<T> {
	data: T;
	meta?: {
		total?: number;
		page?: number;
		limit?: number;
		took?: number;
	};
}

// ── Search / RAG ────────────────────────────────────────────────────────────

export interface IAikosSearchResult {
	id: string;
	content: string;
	score: number;
	documentId: string;
	documentName: string;
	collectionId: string;
	collectionName: string;
	pageNumber?: number;
	metadata?: Record<string, unknown>;
}

export interface IAikosSearchRequest {
	query: string;
	collectionId?: string;
	topK?: number;
	mode?: 'dense' | 'sparse' | 'hybrid';
	denseWeight?: number;
}

// ── Agent / Multi-agent ─────────────────────────────────────────────────────

export interface IAikosAgentResponse {
	answer: string;
	sources: IAikosSearchResult[];
	reasoning?: string;
	faithfulness?: number;
	agentSteps?: IAikosAgentStep[];
	cost?: number;
}

export interface IAikosAgentStep {
	agent: string;
	action: string;
	result?: string;
	duration_ms?: number;
}

export interface IAikosAgentRequest {
	query: string;
	collectionId?: string;
	enableReasoning?: boolean;
	enableSelfRag?: boolean;
}

// ── Tasks ───────────────────────────────────────────────────────────────────

export interface IAikosTask {
	id: string;
	description: string;
	type: 'research' | 'code' | 'review' | 'test' | 'fix';
	status: 'pending' | 'running' | 'completed' | 'failed' | 'paused';
	progress?: number;
	currentStep?: string;
	result?: string;
	cost?: number;
	tokens?: number;
	changedFiles?: string[];
	createdAt: string;
	updatedAt: string;
}

export interface IAikosTaskSubmit {
	description: string;
	type?: IAikosTask['type'];
	context?: string;
}

// ── Approvals ───────────────────────────────────────────────────────────────

export type AikosRiskLevel = 'SAFE' | 'LOW' | 'MEDIUM' | 'HIGH';
export type AikosApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED';

export interface IAikosApproval {
	id: string;
	taskId?: string;
	actionType: string;
	actionDetail?: string;
	riskLevel: AikosRiskLevel;
	context?: string;
	status: AikosApprovalStatus;
	expiresAt: string;
	approvedBy?: string;
	createdAt: string;
}

// ── Collections ─────────────────────────────────────────────────────────────

export interface IAikosCollection {
	id: string;
	name: string;
	description?: string;
	documentCount: number;
	chunkCount: number;
	embeddedCount: number;
	chunkingStrategy: string;
	embeddingModel?: string;
	createdAt: string;
}

// ── NL2SQL ──────────────────────────────────────────────────────────────────

export interface IAikosNL2SQLResponse {
	sql: string;
	result?: Record<string, unknown>[];
	rowCount?: number;
	explanation?: string;
	executionTimeMs?: number;
}

// ── Metrics ─────────────────────────────────────────────────────────────────

export interface IAikosMetrics {
	collections: number;
	documents: number;
	chunks: number;
	totalQueries: number;
	avgLatencyMs: number;
	p95LatencyMs: number;
	dailyCostUsd: number;
	budgetRemainingUsd: number;
	jobsActive: number;
	jobsFailed: number;
}

// ── Health ───────────────────────────────────────────────────────────────────

export interface IAikosHealthStatus {
	status: 'ok' | 'degraded' | 'down';
	services: {
		api: boolean;
		database: boolean;
		redis: boolean;
		qdrant: boolean;
		agentService: boolean;
	};
	version?: string;
}

// ── Unity MCP Bridge (Plan-10) ──────────────────────────────────────────────

export interface IAikosUnitySession {
	id: string;
	projectName: string;
	projectPath: string;
	unityVersion: string;
	platform: string;
	status: 'connected' | 'disconnected' | 'reloading' | string;
	lastHeartbeat: string;
	schemaFingerprint?: string;
	handlerCount?: number;
	isPlaying?: boolean;
	isCompiling?: boolean;
}

export interface IAikosUnityInvokeRequest {
	method: string;
	params?: Record<string, unknown>;
}

export interface IAikosUnityToolDescriptor {
	method: string;
	category: string;
	description: string;
	risk: 'SAFE' | 'LOW' | 'MEDIUM' | 'HIGH';
	params: Record<string, unknown>;
	result: Record<string, unknown>;
	deadlineMs?: number;
}

export interface IAikosUnitySchemaBundle {
	unityVersion: string;
	fingerprint: string;
	tools: IAikosUnityToolDescriptor[];
}

// ── Connection State ────────────────────────────────────────────────────────

export const enum AikosConnectionState {
	Connected = 'connected',
	Disconnected = 'disconnected',
	Connecting = 'connecting',
	Error = 'error',
}
