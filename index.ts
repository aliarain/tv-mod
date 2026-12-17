import {copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import type {ModApi} from '@commandcode/harness';
import {DESIGNS} from './designs.ts';

const REPO = 'https://github.com/nthnclrk/CleanFrame.git';
const VERSION = 'v0.9.0';
const PREVIEW_URL = 'http://127.0.0.1:4795/home/';
const GALLERY_URL = `${PREVIEW_URL}designs.html`;

export function buildPrompt(dir: string, request: string): string {
	return `Help me make my own Samsung Frame TV home screen. The source is CleanFrame, in ${dir}. Its browser preview is already open at ${PREVIEW_URL}. The design I picked is set in app/design.js; app/designs.css holds the styles of all six. Do not edit the other designs.

${request ? `What I want to change: ${request}` : 'First ask me, in one short question, which apps I use and what I want to change about the design.'}

Work in this order:
1. Read AGENTS.md, docs/development.md and docs/interaction-behaviour.md in that folder, then make my change there. Saved settings in the browser win over new defaults in the code, so tell me if I need to clear them to see the change.
2. Run \`python3 scripts/check.py\` and \`node --test scripts/test-device.mjs\` there, then ask me to refresh the preview and confirm it looks right.
3. Only once I am happy, ask if I want it on my TV. If yes, follow stages 1 to 6 of docs/agent-tv-setup-guide.md, one step per message, in plain words.

Rules:
- Ask me before every command that contacts the TV.
- I do the Samsung sign-in, passwords and verification codes myself. Never ask me to paste them here.
- Stop after stage 6. Do not change the TV's Home button or startup settings.`;
}

// Adds the designs to a fresh copy. Throws if CleanFrame's code is not as expected.
export function addDesigns(dir: string): void {
	const app = join(dir, 'app');
	const patch = (file: string, edits: readonly (readonly [string, string])[]): void => {
		let text = readFileSync(join(app, file), 'utf8');
		for (const [from, to] of edits) {
			if (text.split(from).length !== 2)
				throw new Error(`CleanFrame changed: ${from}`);
			text = text.replace(from, to);
		}
		writeFileSync(join(app, file), text);
	};
	patch('main.js', [
		// Each design keeps its own saved settings, so switching always shows the new design.
		["var KEY = 'cleanframe.home.v1'", "var KEY = 'cleanframe.home.v1.' + window.TV_DESIGN.id"],
		['    }\n    return null;\n  }\n  function clean(', '    }\n    return window.TV_DESIGN.look;\n  }\n  function clean('],
		[
			"row.className = 'ph-row k-' + it.kind",
			"row.setAttribute('data-n', '0' + (i + 1));\n      row.className = 'ph-row d-' + Math.min(3, Math.abs(i - anchor)) + ' k-' + it.kind",
		],
	]);
	patch('index.html', [
		['<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="designs.css">'],
		['<script src="device.js"></script>', '<script src="design.js"></script>\n<script src="device.js"></script>'],
	]);
	for (const file of ['designs.css', 'designs.html'])
		copyFileSync(new URL(`./${file}`, import.meta.url), join(app, file));
	chooseDesign(dir, DESIGNS[0].id);
}

// The one file that says which design is on. `?design=<id>` previews another without choosing it.
export function chooseDesign(dir: string, id: string): void {
	writeFileSync(
		join(dir, 'app/design.js'),
		`window.TV_DESIGNS = ${JSON.stringify(DESIGNS, null, 2)};
(function () {
  var asked = /[?&]design=([a-z]+)/.exec(location.search), chosen = '${id}';
  function find(id) { return window.TV_DESIGNS.filter(function (d) { return d.id === id; })[0]; }
  window.TV_DESIGN = asked && find(asked[1]) || find(chosen);
  document.documentElement.className = 'tv-' + window.TV_DESIGN.id;
})();
`,
	);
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
		argumentHint: '[what you want to change]',
		handler: async ({args, exec, ui}) => {
			if (!existsSync(dir)) {
				ui.toast('Downloading CleanFrame, this can take a few minutes...', {durationMs: 300_000});
				// Renamed only once complete, so quitting mid-download never leaves a broken copy.
				const partial = `${dir}.partial`;
				rmSync(partial, {recursive: true, force: true});
				const clone = await exec({
					command: 'git',
					args: ['clone', '--depth', '1', '--branch', VERSION, REPO, partial],
				});
				if (clone.code !== 0)
					return {message: `Could not download CleanFrame: ${clone.stderr.trim()}`};
				addDesigns(partial);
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
				args: [GALLERY_URL],
			});
			if (opened.code !== 0) ui.notify(`Open ${GALLERY_URL} in your browser.`);
			const choice = await ui.select({
				title: 'Which design do you want? They are all open in your browser.',
				options: DESIGNS.map(({name, about}) => ({label: name, description: about})),
			});
			const design = DESIGNS.find(({name}) => name === choice);
			if (!design) return {message: 'No design picked. Type /tv when you want to choose one.'};
			chooseDesign(dir, design.id);
			return {prompt: buildPrompt(dir, args.trim())};
		},
	});
}
