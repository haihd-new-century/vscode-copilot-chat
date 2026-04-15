/*---------------------------------------------------------------------------------------------
 *  AIKOS AI — Auto-Capture (captures Copilot chat answers → AIKOS dataset)
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { ILogService } from '../../platform/log/common/logService';
import { IFetcherService } from '../../platform/networking/common/fetcherService';
import { Disposable } from '../../util/vs/base/common/lifecycle';
import { IExtensionContribution } from '../common/contributions';
import { IAikosService } from '../../platform/aikos/aikosService';

interface ICapturedInteraction {
	question: string;
	answer: string;
	participant: string;
	command?: string;
	languageId?: string;
	workspaceFolder?: string;
	timestamp: string;
}

/**
 * Listens to Copilot chat feedback events. When users give a thumbs-up
 * to a response, captures the Q&A pair and sends it to AIKOS as a
 * knowledge dataset entry.
 *
 * This helps build a project-specific knowledge base from validated answers.
 */
export class AikosAutoCapture extends Disposable implements IExtensionContribution {
	public readonly id = 'aikos-auto-capture';

	private _captureQueue: ICapturedInteraction[] = [];
	private _flushTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly _flushIntervalMs = 30_000;
	private readonly _maxQueueSize = 20;

	constructor(
		@IAikosService private readonly aikosService: IAikosService,
		@IFetcherService private readonly fetcherService: IFetcherService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// Register capture command (called programmatically or from chat follow-up)
		this._register(vscode.commands.registerCommand('aikos.captureAnswer', (interaction: ICapturedInteraction) => {
			this._enqueue(interaction);
		}));

		// Register manual capture command
		this._register(vscode.commands.registerCommand('aikos.captureLastAnswer', async () => {
			// This is triggered by the user to capture the last chat interaction
			const question = await vscode.window.showInputBox({
				prompt: 'What was the question? (for metadata)',
				placeHolder: 'The question that generated this answer...',
			});
			if (!question) {
				return;
			}

			// Get clipboard content as proxy for "last answer"
			const answer = await vscode.env.clipboard.readText();
			if (!answer || answer.length < 10) {
				vscode.window.showWarningMessage('Copy the answer to clipboard first, then run this command.');
				return;
			}

			this._enqueue({
				question,
				answer,
				participant: 'manual-capture',
				workspaceFolder: vscode.workspace.workspaceFolders?.[0]?.name,
				timestamp: new Date().toISOString(),
			});

			vscode.window.showInformationMessage('Answer captured for AIKOS knowledge base.');
		}));

		// Start periodic flush
		this._flushTimer = setInterval(() => this._flush(), this._flushIntervalMs);
		this._register({ dispose: () => clearInterval(this._flushTimer!) });

		this.logService.info('[AIKOS] Auto-capture initialized.');
	}

	private _enqueue(interaction: ICapturedInteraction): void {
		this._captureQueue.push(interaction);
		this.logService.debug(`[AIKOS] Captured interaction (queue: ${this._captureQueue.length})`);

		if (this._captureQueue.length >= this._maxQueueSize) {
			this._flush();
		}
	}

	private async _flush(): Promise<void> {
		if (this._captureQueue.length === 0 || !this.aikosService.isAvailable()) {
			return;
		}

		const batch = this._captureQueue.splice(0);
		const baseUrl = this.aikosService.config.apiUrl;

		try {
			await this.fetcherService.fetch(`${baseUrl}/datasets/capture`, {
				callSite: 'aikos-capture',
				method: 'POST',
				json: { interactions: batch },
				timeout: 15_000,
			});

			this.logService.info(`[AIKOS] Flushed ${batch.length} captured interactions.`);
		} catch (e) {
			this.logService.warn(`[AIKOS] Capture flush failed: ${String(e)}`);
			// Re-queue on failure (but don't exceed max)
			this._captureQueue.unshift(...batch.slice(0, this._maxQueueSize - this._captureQueue.length));
		}
	}

	override dispose(): void {
		// Flush remaining on dispose
		this._flush();
		super.dispose();
	}
}
