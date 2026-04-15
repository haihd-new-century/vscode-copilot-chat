/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — MCP Bridge (auto-configures MCP server connection)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosService } from '../../platform/aikos/aikosService';
import { AikosConnectionState } from '../../platform/aikos/aikosTypes';

const MCP_SERVER_NAME = 'aikos-knowledge-os';

export class AikosMcpBridge extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-mcp-bridge';

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Auto-configure MCP when connected
		this._register(this.aikosService.onDidChangeConnectionState(state => {
			if (state === AikosConnectionState.Connected) {
				this._ensureMcpConfig();
			}
		}));

		// Initial check
		if (this.aikosService.isAvailable()) {
			this._ensureMcpConfig();
		}
	}

	private async _ensureMcpConfig(): Promise<void> {
		try {
			const mcpUrl = this.aikosService.config.mcpServerUrl;
			if (!mcpUrl) {
				return;
			}

			// Check if MCP server config already exists in settings
			const mcpConfig = vscode.workspace.getConfiguration('github.copilot');
			const existingServers = mcpConfig.get<Record<string, unknown>>('chat.mcpServers', {});

			if (existingServers[MCP_SERVER_NAME]) {
				this.logService.debug('[AIKOS] MCP server already configured.');
				return;
			}

			// Prompt user to add AIKOS MCP server
			const action = await vscode.window.showInformationMessage(
				'AIKOS MCP server detected. Add it to Copilot Chat for enhanced tool access?',
				'Add MCP Server',
				'Not Now',
			);

			if (action !== 'Add MCP Server') {
				return;
			}

			const updatedServers = {
				...existingServers,
				[MCP_SERVER_NAME]: {
					url: `${mcpUrl}/sse`,
					description: 'AIKOS Knowledge OS — RAG, agents, approvals, NL2SQL',
				},
			};

			await mcpConfig.update(
				'chat.mcpServers',
				updatedServers,
				vscode.ConfigurationTarget.Workspace,
			);

			this.logService.info(`[AIKOS] MCP server configured: ${mcpUrl}`);
			vscode.window.showInformationMessage(`AIKOS MCP server added: ${mcpUrl}/sse`);
		} catch (e) {
			this.logService.warn(`[AIKOS] Failed to configure MCP bridge: ${String(e)}`);
		}
	}
}
