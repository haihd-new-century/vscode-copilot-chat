/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — WebSocket Service (real-time approval notifications)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { Emitter, Event } from '../../util/vs/base/common/event';
import { IExtensionContribution } from '../common/contributions';
import { IAikosService } from '../../platform/aikos/aikosService';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosApproval, AikosConnectionState, AikosRiskLevel } from '../../platform/aikos/aikosTypes';

// ── Event Types ────────────────────────────────────────────────────────────

export interface IAikosApprovalEvent {
	type: 'created' | 'approved' | 'rejected' | 'expired';
	approval: IAikosApproval;
}

export interface IAikosTaskEvent {
	type: 'started' | 'progress' | 'completed' | 'failed';
	taskId: string;
	description?: string;
	progress?: number;
	result?: string;
}

// ── WebSocket Service ──────────────────────────────────────────────────────

export class AikosWebSocketService extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-websocket';

	private _socket: any; // socket.io Socket instance
	private _reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	private _reconnectAttempts = 0;
	private readonly _maxReconnectAttempts = 10;
	private readonly _baseReconnectDelay = 2000;

	private readonly _onApprovalEvent = this._register(new Emitter<IAikosApprovalEvent>());
	readonly onApprovalEvent: Event<IAikosApprovalEvent> = this._onApprovalEvent.event;

	private readonly _onTaskEvent = this._register(new Emitter<IAikosTaskEvent>());
	readonly onTaskEvent: Event<IAikosTaskEvent> = this._onTaskEvent.event;

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Connect when AIKOS is available
		this._register(this.aikosService.onDidChangeConnectionState(state => {
			if (state === AikosConnectionState.Connected) {
				this._connect();
			} else if (state === AikosConnectionState.Disconnected) {
				this._disconnect();
			}
		}));

		// Initial connection if already connected
		if (this.aikosService.isAvailable()) {
			this._connect();
		}

		// Wire up notification display
		this._register(this.onApprovalEvent(e => this._showApprovalNotification(e)));
		this._register(this.onTaskEvent(e => this._showTaskNotification(e)));
	}

	// ── Connection Management ──────────────────────────────────────────────

	private async _connect(): Promise<void> {
		if (this._socket?.connected) {
			return;
		}

		const wsUrl = this.aikosService.config.apiUrl.replace('/api/v1', '');

		try {
			// Dynamic import — socket.io-client is an external dependency
			const { io } = await import('socket.io-client');

			this._socket = io(wsUrl, {
				path: '/ws',
				transports: ['websocket', 'polling'],
				reconnection: false, // We handle reconnection ourselves
				timeout: 10_000,
			});

			this._socket.on('connect', () => {
				this.logService.info('[AIKOS WS] Connected');
				this._reconnectAttempts = 0;

				// Subscribe to approval and task events
				this._socket.emit('subscribe', { channels: ['approvals', 'tasks'] });
			});

			this._socket.on('disconnect', (reason: string) => {
				this.logService.info(`[AIKOS WS] Disconnected: ${reason}`);
				this._scheduleReconnect();
			});

			this._socket.on('connect_error', (err: Error) => {
				this.logService.debug(`[AIKOS WS] Connection error: ${err.message}`);
				this._scheduleReconnect();
			});

			// ── Approval Events ────────────────────────────────────────────

			this._socket.on('approval:created', (data: IAikosApproval) => {
				this._onApprovalEvent.fire({ type: 'created', approval: data });
				// Refresh approval view
				vscode.commands.executeCommand('aikos.approvalsView.refresh');
			});

			this._socket.on('approval:approved', (data: IAikosApproval) => {
				this._onApprovalEvent.fire({ type: 'approved', approval: data });
				vscode.commands.executeCommand('aikos.approvalsView.refresh');
			});

			this._socket.on('approval:rejected', (data: IAikosApproval) => {
				this._onApprovalEvent.fire({ type: 'rejected', approval: data });
				vscode.commands.executeCommand('aikos.approvalsView.refresh');
			});

			this._socket.on('approval:expired', (data: IAikosApproval) => {
				this._onApprovalEvent.fire({ type: 'expired', approval: data });
				vscode.commands.executeCommand('aikos.approvalsView.refresh');
			});

			// ── Task Events ────────────────────────────────────────────────

			this._socket.on('task:started', (data: IAikosTaskEvent) => {
				this._onTaskEvent.fire({ ...data, type: 'started' });
			});

			this._socket.on('task:progress', (data: IAikosTaskEvent) => {
				this._onTaskEvent.fire({ ...data, type: 'progress' });
			});

			this._socket.on('task:completed', (data: IAikosTaskEvent) => {
				this._onTaskEvent.fire({ ...data, type: 'completed' });
			});

			this._socket.on('task:failed', (data: IAikosTaskEvent) => {
				this._onTaskEvent.fire({ ...data, type: 'failed' });
			});

		} catch (e) {
			this.logService.warn(`[AIKOS WS] Failed to initialize: ${String(e)}`);
			this._scheduleReconnect();
		}
	}

	private _disconnect(): void {
		this._clearReconnect();
		if (this._socket) {
			this._socket.disconnect();
			this._socket = undefined;
		}
	}

	private _scheduleReconnect(): void {
		this._clearReconnect();

		if (this._reconnectAttempts >= this._maxReconnectAttempts) {
			this.logService.warn('[AIKOS WS] Max reconnect attempts reached. Use "AIKOS: Show Status" to reconnect.');
			return;
		}

		// Exponential backoff with jitter
		const delay = Math.min(
			this._baseReconnectDelay * Math.pow(2, this._reconnectAttempts) + Math.random() * 1000,
			30_000,
		);

		this._reconnectAttempts++;
		this.logService.debug(`[AIKOS WS] Reconnecting in ${Math.round(delay)}ms (attempt ${this._reconnectAttempts})`);

		this._reconnectTimer = setTimeout(() => {
			if (this.aikosService.isAvailable()) {
				this._connect();
			}
		}, delay);
	}

	private _clearReconnect(): void {
		if (this._reconnectTimer) {
			clearTimeout(this._reconnectTimer);
			this._reconnectTimer = undefined;
		}
	}

	// ── Notifications ──────────────────────────────────────────────────────

	private _showApprovalNotification(event: IAikosApprovalEvent): void {
		const { approval } = event;

		if (event.type === 'created') {
			const riskIcon = this._getRiskIcon(approval.riskLevel);
			const message = `${riskIcon} AIKOS: New ${approval.riskLevel} approval — ${approval.actionType}`;

			// Auto-approve SAFE/LOW if configured
			const config = this.aikosService.config;
			if (
				(approval.riskLevel === 'SAFE' && config.config.autoApproveSafe) ||
				(approval.riskLevel === 'LOW' && config.config.autoApproveLow)
			) {
				this.apiClient.approveAction(approval.id).then(() => {
					this.logService.info(`[AIKOS] Auto-approved ${approval.riskLevel} action: ${approval.id}`);
				}).catch(e => {
					this.logService.warn(`[AIKOS] Auto-approve failed: ${String(e)}`);
				});
				return;
			}

			// Show notification with action buttons
			vscode.window.showInformationMessage(
				message,
				'Approve',
				'Reject',
				'View Details',
			).then(action => {
				switch (action) {
					case 'Approve':
						vscode.commands.executeCommand('aikos.approveAction', approval.id);
						break;
					case 'Reject':
						vscode.commands.executeCommand('aikos.rejectAction', approval.id);
						break;
					case 'View Details':
						vscode.commands.executeCommand('aikos.approvalsView.focus');
						break;
				}
			});
		}
	}

	private _showTaskNotification(event: IAikosTaskEvent): void {
		switch (event.type) {
			case 'completed':
				vscode.window.showInformationMessage(
					`AIKOS: Task completed — ${event.description ?? event.taskId}`,
					'View Result',
				).then(action => {
					if (action === 'View Result') {
						vscode.commands.executeCommand('workbench.action.chat.open', {
							query: `@aikos /status`,
						});
					}
				});
				break;
			case 'failed':
				vscode.window.showWarningMessage(
					`AIKOS: Task failed — ${event.description ?? event.taskId}`,
				);
				break;
		}
	}

	private _getRiskIcon(risk: AikosRiskLevel): string {
		switch (risk) {
			case 'SAFE': return '\u2705';
			case 'LOW': return '\u2139\ufe0f';
			case 'MEDIUM': return '\u26a0\ufe0f';
			case 'HIGH': return '\ud83d\uded1';
		}
	}

	// ── Dispose ────────────────────────────────────────────────────────────

	override dispose(): void {
		this._disconnect();
		super.dispose();
	}
}
