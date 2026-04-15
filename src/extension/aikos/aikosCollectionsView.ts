/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Collections Tree View
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosApiClient } from './aikosApiClient';
import { IAikosService } from '../../platform/aikos/aikosService';
import { IAikosCollection } from '../../platform/aikos/aikosTypes';

class CollectionTreeItem extends vscode.TreeItem {
	constructor(public readonly collection: IAikosCollection) {
		super(collection.name, vscode.TreeItemCollapsibleState.None);

		this.description = `${collection.documentCount} docs, ${collection.chunkCount} chunks`;
		this.tooltip = [
			collection.name,
			collection.description ?? '',
			`Documents: ${collection.documentCount}`,
			`Chunks: ${collection.chunkCount} (${collection.embeddedCount} embedded)`,
			`Strategy: ${collection.chunkingStrategy}`,
			collection.embeddingModel ? `Model: ${collection.embeddingModel}` : '',
			`Created: ${collection.createdAt}`,
		].filter(Boolean).join('\n');

		this.contextValue = 'collection';
		this.iconPath = new vscode.ThemeIcon('library');

		this.command = {
			command: 'aikos.selectCollection',
			title: 'Select Collection',
			arguments: [collection.id, collection.name],
		};
	}
}

class CollectionTreeDataProvider implements vscode.TreeDataProvider<CollectionTreeItem> {
	private readonly _onDidChangeTreeData = new vscode.EventEmitter<void>();
	readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

	constructor(private readonly apiClient: IAikosApiClient) {}

	refresh(): void {
		this._onDidChangeTreeData.fire();
	}

	getTreeItem(element: CollectionTreeItem): vscode.TreeItem {
		return element;
	}

	async getChildren(): Promise<CollectionTreeItem[]> {
		try {
			const collections = await this.apiClient.getCollections();
			return collections.map(c => new CollectionTreeItem(c));
		} catch {
			return [];
		}
	}
}

export class AikosCollectionsViewContribution extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-collections-view';

	private readonly _dataProvider: CollectionTreeDataProvider;

	constructor(
		@IAikosApiClient private readonly apiClient: IAikosApiClient,
		@IAikosService private readonly aikosService: IAikosService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		this._dataProvider = new CollectionTreeDataProvider(this.apiClient);

		const treeView = vscode.window.createTreeView('aikos.collectionsView', {
			treeDataProvider: this._dataProvider,
			showCollapseAll: false,
		});
		this._register(treeView);

		// Refresh command
		this._register(vscode.commands.registerCommand('aikos.collectionsView.refresh', () => {
			this._dataProvider.refresh();
		}));

		// Select collection command
		this._register(vscode.commands.registerCommand('aikos.selectCollection', async (id: string, name: string) => {
			await vscode.workspace.getConfiguration('aikos').update('defaultCollection', id, vscode.ConfigurationTarget.Workspace);
			vscode.window.showInformationMessage(`Default collection set to: ${name}`);
			this._dataProvider.refresh();
		}));

		// Auto-refresh on connection state changes
		this._register(this.aikosService.onDidChangeConnectionState(() => {
			this._dataProvider.refresh();
		}));

		this.logService.info('[AIKOS] Collections view registered.');
	}
}
