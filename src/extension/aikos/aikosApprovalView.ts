/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Approval Tree View
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';
import { IAikosApproval, AikosRiskLevel } from '../../platform/aikos/aikosTypes';

class ApprovalTreeItem extends vscode.TreeItem {
	constructor(public readonly approval: IAikosApproval) {
		super(approval.actionType, vscode.TreeItemCollapsibleState.None);

		this.description = approval.actionDetail ?? '';
		this.tooltip = `[${approval.riskLevel}] ${approval.actionType}\n${approval.actionDetail ?? ''}\nExpires: ${approval.expiresAt}`;
		this.contextValue = `approval-${approval.riskLevel.toLowerCase()}`;

		this.iconPath = this._getIcon(approval.riskLevel);
	}

	private _getIcon(risk: AikosRiskLevel): vscode.ThemeIcon {
		switch (risk) {
			case 'SAFE': return new vscode.ThemeIcon('check', new vscode.ThemeColor('charts.green'));
			case 'LOW': return new vscode.ThemeIcon('info', new vscode.ThemeColor('charts.blue'));
			case 'MEDIUM': return new vscode.ThemeIcon('warning', new vscode.ThemeColor('charts.yellow'));
			case 'HIGH': return new vscode.ThemeIcon('error', new vscode.ThemeColor('charts.red'));
		}
	}
}

class ApprovalTreeDataProvider implements vscode.TreeDataProvider<ApprovalTreeItem> {
	private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

	private _approvals: IAikosApproval[] = [];

	get itemCount(): number {
		return this._approvals.length;
	}

	constructor(private readonly apiClient: IAikosApiClient) {}

	refresh(): void {
		this._onDidChangeTreeData.fire();
	}

	getTreeItem(element: ApprovalTreeItem): vscode.TreeItem {
		return element;
	}

	async getChildren(): Promise<ApprovalTreeItem[]> {
		try {
			this._approvals = await this.apiClient.getPendingApprovals();
			return this._approvals.map(a => new ApprovalTreeItem(a));
		} catch {
			return [];
		}
	}
}

export class AikosApprovalViewContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-approval-view';

	private readonly _dataProvider: ApprovalTreeDataProvider;

	private _treeView: vscode.TreeView<ApprovalTreeItem> | undefined;

	constructor(
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@IAikosService private readonly aikosService: IAikosService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		this._dataProvider = new ApprovalTreeDataProvider(this.apiClient);

		this._treeView = vscode.window.createTreeView('aikos.approvalsView', {
			treeDataProvider: this._dataProvider,
			showCollapseAll: false,
		});
		this._register(this._treeView);

		// Update badge count when data changes
		this._dataProvider.onDidChangeTreeData(() => {
			this._updateBadge();
		});

		// Refresh command
		this._register(vscode.commands.registerCommand('aikos.approvalsView.refresh', () => {
			this._dataProvider.refresh();
		}));

		// Auto-refresh on connection state changes
		this._register(this.aikosService.onDidChangeConnectionState(() => {
			this._dataProvider.refresh();
		}));

		// Periodic refresh every 15s
		const interval = setInterval(() => this._dataProvider.refresh(), 15_000);
		this._register({ dispose: () => clearInterval(interval) });

		this.logService.info('[AIKOS] Approval view registered.');
	}

	private async _updateBadge(): Promise<void> {
		if (!this._treeView) {
			return;
		}
		const count = this._dataProvider.itemCount;
		this._treeView.badge = count > 0
			? { value: count, tooltip: `${count} pending approval${count > 1 ? 's' : ''}` }
			: undefined;
	}
}
