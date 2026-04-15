/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Extension Contribution (registration entry point)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { IInstantiationService } from '../../util/vs/platform/instantiation/common/instantiation';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosService } from '../../platform/aikos/aikosService';
import { AikosParticipant } from './aikosParticipant';
import { AikosToolsContribution } from './aikosTools';
import { AikosCommandsContribution } from './aikosCommands';
import { AikosApprovalViewContribution } from './aikosApprovalView';
import { AikosCollectionsViewContribution } from './aikosCollectionsView';
import { AikosMcpBridge } from './aikosMcpBridge';
import { AikosWebSocketService } from './aikosWebSocket';
import { AikosRagInjector } from './aikosRagInjector';
import { AikosAdvancedToolsContribution } from './aikosAdvancedTools';
import { AikosAutoCapture } from './aikosAutoCapture';
import { AikosConnectionState } from '../../platform/aikos/aikosTypes';

export class AikosContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-contribution';

	private _statusBarItem: vscode.StatusBarItem | undefined;

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.logService.info('[AIKOS] Initializing AIKOS contribution...');

		// Register sub-contributions
		this._register(this.instantiationService.createInstance(AikosParticipant));
		this._register(this.instantiationService.createInstance(AikosToolsContribution));
		this._register(this.instantiationService.createInstance(AikosCommandsContribution));
		this._register(this.instantiationService.createInstance(AikosApprovalViewContribution));
		this._register(this.instantiationService.createInstance(AikosCollectionsViewContribution));
		this._register(this.instantiationService.createInstance(AikosMcpBridge));
		this._register(this.instantiationService.createInstance(AikosWebSocketService));
		this._register(this.instantiationService.createInstance(AikosRagInjector));
		this._register(this.instantiationService.createInstance(AikosAdvancedToolsContribution));
		this._register(this.instantiationService.createInstance(AikosAutoCapture));

		// Status bar
		this._createStatusBar();

		// React to connection changes
		this._register(this.aikosService.onDidChangeConnectionState(state => {
			this._updateStatusBar(state);
		}));

		// Set initial status
		this._updateStatusBar(this.aikosService.connectionState);

		this.logService.info('[AIKOS] AIKOS contribution initialized.');
	}

	private _createStatusBar(): void {
		this._statusBarItem = vscode.window.createStatusBarItem(
			vscode.StatusBarAlignment.Right,
			50,
		);
		this._statusBarItem.command = 'aikos.showStatus';
		this._statusBarItem.show();
		this._register({ dispose: () => this._statusBarItem?.dispose() });
	}

	private _updateStatusBar(state: AikosConnectionState): void {
		if (!this._statusBarItem) {
			return;
		}

		switch (state) {
			case AikosConnectionState.Connected:
				this._statusBarItem.text = '$(database) AIKOS';
				this._statusBarItem.tooltip = 'AIKOS: Connected';
				this._statusBarItem.backgroundColor = undefined;
				break;
			case AikosConnectionState.Connecting:
				this._statusBarItem.text = '$(sync~spin) AIKOS';
				this._statusBarItem.tooltip = 'AIKOS: Connecting...';
				this._statusBarItem.backgroundColor = undefined;
				break;
			case AikosConnectionState.Error:
				this._statusBarItem.text = '$(warning) AIKOS';
				this._statusBarItem.tooltip = 'AIKOS: Error';
				this._statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
				break;
			case AikosConnectionState.Disconnected:
			default:
				this._statusBarItem.text = '$(circle-slash) AIKOS';
				this._statusBarItem.tooltip = 'AIKOS: Disconnected';
				this._statusBarItem.backgroundColor = undefined;
				break;
		}
	}
}
