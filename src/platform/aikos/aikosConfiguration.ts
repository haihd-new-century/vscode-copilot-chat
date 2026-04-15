/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Configuration Service
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { Emitter, Event } from '../../util/vs/base/common/event';

const AIKOS_SECTION = 'aikos';

export interface IAikosConfig {
	enabled: boolean;
	apiUrl: string;
	agentServiceUrl: string;
	mcpServerUrl: string;
	defaultCollection: string;
	autoApproveSafe: boolean;
	autoApproveLow: boolean;
}

export class AikosConfiguration extends Disposable {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	constructor() {
		super();
		this._register(
			vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(AIKOS_SECTION)) {
					this._onDidChange.fire();
				}
			})
		);
	}

	private _get<T>(key: string, defaultValue: T): T {
		return vscode.workspace.getConfiguration(AIKOS_SECTION).get<T>(key, defaultValue);
	}

	get config(): IAikosConfig {
		return {
			enabled: this._get('enabled', true),
			apiUrl: this._get('apiUrl', 'http://localhost:3001/api/v1'),
			agentServiceUrl: this._get('agentServiceUrl', 'http://localhost:8100'),
			mcpServerUrl: this._get('mcpServerUrl', 'http://localhost:3100'),
			defaultCollection: this._get('defaultCollection', ''),
			autoApproveSafe: this._get('autoApprove.safe', true),
			autoApproveLow: this._get('autoApprove.low', true),
		};
	}

	get enabled(): boolean { return this.config.enabled; }
	get apiUrl(): string { return this.config.apiUrl; }
	get agentServiceUrl(): string { return this.config.agentServiceUrl; }
	get mcpServerUrl(): string { return this.config.mcpServerUrl; }
	get defaultCollection(): string { return this.config.defaultCollection; }
}
