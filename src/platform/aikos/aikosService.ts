/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Core Service (DI)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { ILogService } from '../log/common/logService';
import { createServiceIdentifier } from '../../util/common/services';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { Emitter, Event } from '../../util/vs/base/common/event';
import { AikosConnectionState, IAikosHealthStatus } from './aikosTypes';
import { AikosConfiguration } from './aikosConfiguration';

export const IAikosService = createServiceIdentifier<IAikosService>('IAikosService');

export interface IAikosService {
	readonly _serviceBrand: undefined;
	readonly onDidChangeConnectionState: Event<AikosConnectionState>;
	readonly connectionState: AikosConnectionState;
	readonly config: AikosConfiguration;
	healthCheck(): Promise<IAikosHealthStatus | undefined>;
	isAvailable(): boolean;
}

export class AikosService extends Disposable implements IAikosService {
	declare readonly _serviceBrand: undefined;

	private _connectionState: AikosConnectionState = AikosConnectionState.Disconnected;
	private _healthCheckInterval: ReturnType<typeof setInterval> | undefined;
	private _lastHealth: IAikosHealthStatus | undefined;

	private readonly _onDidChangeConnectionState = this._register(new Emitter<AikosConnectionState>());
	readonly onDidChangeConnectionState: Event<AikosConnectionState> = this._onDidChangeConnectionState.event;

	readonly config: AikosConfiguration;

	constructor(
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.config = this._register(new AikosConfiguration());

		// Start health check polling
		if (this.config.enabled) {
			this._startHealthCheck();
		}

		// React to config changes
		this._register(this.config.onDidChange(() => {
			if (this.config.enabled) {
				this._startHealthCheck();
			} else {
				this._stopHealthCheck();
				this._setConnectionState(AikosConnectionState.Disconnected);
			}
		}));
	}

	get connectionState(): AikosConnectionState {
		return this._connectionState;
	}

	isAvailable(): boolean {
		return this._connectionState === AikosConnectionState.Connected;
	}

	async healthCheck(): Promise<IAikosHealthStatus | undefined> {
		if (!this.config.enabled) {
			return undefined;
		}

		try {
			const response = await fetch(`${this.config.apiUrl}/health/status`, {
				method: 'GET',
				signal: AbortSignal.timeout(5000),
			});

			if (response.ok) {
				const data = await response.json() as { data?: IAikosHealthStatus } & IAikosHealthStatus;
				this._lastHealth = data?.data ?? data;
				this._setConnectionState(AikosConnectionState.Connected);
				return this._lastHealth;
			}

			this._setConnectionState(AikosConnectionState.Error);
			return undefined;
		} catch (e) {
			this.logService.debug(`[AIKOS] Health check failed: ${String(e)}`);
			this._setConnectionState(AikosConnectionState.Disconnected);
			return undefined;
		}
	}

	private _setConnectionState(state: AikosConnectionState): void {
		if (this._connectionState !== state) {
			this._connectionState = state;
			this._onDidChangeConnectionState.fire(state);
			this.logService.info(`[AIKOS] Connection state: ${state}`);
		}
	}

	private _startHealthCheck(): void {
		this._stopHealthCheck();
		// Initial check
		this.healthCheck();
		// Poll every 30s
		this._healthCheckInterval = setInterval(() => this.healthCheck(), 30_000);
	}

	private _stopHealthCheck(): void {
		if (this._healthCheckInterval) {
			clearInterval(this._healthCheckInterval);
			this._healthCheckInterval = undefined;
		}
	}

	override dispose(): void {
		this._stopHealthCheck();
		super.dispose();
	}
}
