import {existsSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import type {ModApi} from '@commandcode/harness';

const REPO = 'https://github.com/nthnclrk/CleanFrame.git';
const VERSION = 'v0.9.0';
const PREVIEW_URL = 'http://127.0.0.1:4795/home/';

export function buildPrompt(dir: string, request: string): string {
	return `Help me make my own Samsung Frame TV home screen. The source is CleanFrame, in ${dir}. Its browser preview is already open at ${PREVIEW_URL}. It starts in the List layout with extra motion (the tv-mod block at the end of app/style.css). Keep both unless I ask for something else.

${request ? `What I want: ${request}` : 'First ask me, in one short question, what I want it to look like and which apps I use.'}

Work in this order:
1. Read AGENTS.md, docs/development.md and docs/interaction-behaviour.md in that folder, then make my change there. Saved settings in the browser win over new defaults in the code, so tell me if I need to clear them to see the change.
2. Run \`python3 scripts/check.py\` and \`node --test scripts/test-device.mjs\` there, then ask me to refresh the preview and confirm it looks right.
3. Only once I am happy, ask if I want it on my TV. If yes, follow stages 1 to 6 of docs/agent-tv-setup-guide.md, one step per message, in plain words.

Rules:
- Ask me before every command that contacts the TV.
- I do the Samsung sign-in, passwords and verification codes myself. Never ask me to paste them here.
- Stop after stage 6. Do not change the TV's Home button or startup settings.`;
}

// Makes List the starting look and adds its motion. Throws if CleanFrame's code is not as expected.
export function applyListLook(dir: string): void {
	const mainPath = join(dir, 'app/main.js');
	let main = readFileSync(mainPath, 'utf8');
	for (const [from, to] of [
		["LOOK_VALUES.layout, legacyList ? 'list' : 'dock')", "LOOK_VALUES.layout, 'list')"],
		["LOOK_VALUES.focus, legacyList ? 'type' : 'glass')", "LOOK_VALUES.focus, 'type')"],
		["row.className = 'ph-row k-' + it.kind", "row.className = 'ph-row d-' + Math.min(3, Math.abs(i - anchor)) + ' k-' + it.kind"],
	] as const) {
		if (main.split(from).length !== 2) throw new Error(`CleanFrame changed: ${from}`);
		main = main.replace(from, to);
	}
	const css = readFileSync(new URL('./list.css', import.meta.url), 'utf8');
	const stylePath = join(dir, 'app/style.css');
	writeFileSync(mainPath, main);
	writeFileSync(stylePath, readFileSync(stylePath, 'utf8') + css);
}

async function isPreviewUp(): Promise<boolean> {
	try {
		const response = await fetch(PREVIEW_URL, {signal: AbortSignal.timeout(1000)});
		return (await response.text()).includes('CleanFrame');
	} catch {
		return false;
	}
}

export default function (cmd: ModApi): void {
	const dir = join(homedir(), 'cleanframe-tv');

	async function startPreview(): Promise<string | undefined> {
		if (await isPreviewUp()) return undefined;
		let output = '';
		let isRunning = true;
		// The host also stops this process when the session ends.
		const preview = new AbortController();
		cmd.process
			.spawn({
				command: 'python3',
				args: ['scripts/preview.py', '--public-fonts'],
				cwd: dir,
				signal: preview.signal,
				onOutput: chunk => {
					output = (output + chunk).slice(-500);
				},
			})
			.catch(error => {
				output ||= String(error);
			})
			.finally(() => {
				isRunning = false;
			});
		for (let attempt = 0; attempt < 20 && isRunning; attempt++) {
			await new Promise(resolve => setTimeout(resolve, 250));
			if (await isPreviewUp()) return undefined;
		}
		preview.abort();
		return output.trim() || 'it did not answer in time';
	}

	cmd.addCommand({
		name: 'tv',
		description: 'Make your own Samsung Frame TV home screen',
		argumentHint: '[what you want it to look like]',
		handler: async ({args, exec, ui}) => {
			if (!existsSync(dir)) {
				ui.toast('Downloading CleanFrame, about a minute...', {durationMs: 60_000});
				// Renamed only once complete, so quitting mid-download never leaves a broken copy.
				const partial = `${dir}.partial`;
				rmSync(partial, {recursive: true, force: true});
				const clone = await exec({
					command: 'git',
					args: ['clone', '--depth', '1', '--branch', VERSION, REPO, partial],
				});
				if (clone.code !== 0)
					return {message: `Could not download CleanFrame: ${clone.stderr.trim()}`};
				applyListLook(partial);
				renameSync(partial, dir);
			}
			const problem = await startPreview();
			if (problem)
				return {
					message: `The preview did not start. It needs Python 3.10 or newer and port 4795 free. Details: ${problem}`,
				};
			// shortcut: macOS and Linux only, add Windows when someone needs it.
			const opened = await exec({
				command: process.platform === 'darwin' ? 'open' : 'xdg-open',
				args: [PREVIEW_URL],
			});
			if (opened.code !== 0) ui.notify(`Open ${PREVIEW_URL} in your browser.`);
			return {prompt: buildPrompt(dir, args.trim())};
		},
	});
}
