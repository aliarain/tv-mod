import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import type {ModApi} from '@commandcode/harness';
import {DESIGNS} from './designs.ts';
import {undoAndroidTv} from './android.ts';
import {putOnTv} from './tv.ts';

const REPO = 'https://github.com/nthnclrk/CleanFrame.git';
const VERSION = 'v0.9.0';
const PREVIEW_URL = 'http://127.0.0.1:4795/home/';
const GALLERY_URL = `${PREVIEW_URL}designs.html`;
// designs.css as first released, from before the mod kept its own record of what it wrote.
const FIRST_STYLES = '87cab2bce43c7900ad71a1a4ae8f2c94c7172792d2104f7e26d85f6aab31950a';

// CleanFrame starts with nine fixed apps, some for one country only. Swap the ones this TV does not have.
const KEEP_INSTALLED = `  function keepInstalled(entries) {
    var home, c;
    try { if (localStorage.getItem(KEY + '.apps')) return; } catch (e) { return; }
    home = S.c.home.filter(function (id) { return inputId(id) || ALPHA.indexOf(id) >= 0; });
    entries.forEach(function (entry) {
      var id = PRIMARY.indexOf(entry.brand) >= 0 ? entry.brand : entry.appId;
      if (home.length < S.c.home.length && (entry.rank < 30 || !home.length) && ALPHA.indexOf(id) >= 0 && home.indexOf(id) < 0) home.push(id);
    });
    if (!home.length) return;
    c = next(home, S.c.recent.slice());
    if (home.indexOf(c.lastApp) < 0) c.lastApp = home[0];
    if (!write(c, 'Apps on this TV')) return;
    try { localStorage.setItem(KEY + '.apps', '1'); } catch (e) { /* Tried again next time. */ }
    if (home.indexOf(S.sel) < 0) setSel(home[0]);
  }
`;

export function buildPrompt(dir: string, request: string): string {
	return `Help me make my own TV home screen, for a Samsung TV or an Android TV. The source is CleanFrame, in ${dir}. Its browser preview is already open at ${PREVIEW_URL}. The design I picked is set in app/design.js; app/designs.css holds the styles of all six. Do not edit the other designs.

${request ? `What I want to change: ${request}` : 'First ask me, in one short question, which apps I use and what I want to change about the design.'}

Work in this order:
1. Read AGENTS.md, docs/development.md and docs/interaction-behaviour.md in that folder, then make my change there. Saved settings in the browser win over new defaults in the code, so tell me if I need to clear them to see the change.
2. Run \`python3 scripts/check.py\` and \`node --test scripts/test-device.mjs\` there, then ask me to refresh the preview and confirm it looks right.
3. Once I am happy, tell me to type \`/tv install\`. That puts it on my TV by itself, so do not follow the TV setup guides in that folder.

Rules:
- Do not run commands that contact the TV.
- Never read or change the .local folder. It holds my Samsung certificates.
- Do not change the TV's Home button or startup settings.`;
}

// Adds the designs to a new copy, or brings an older one up to date. Throws if CleanFrame's code is not as expected.
export function addDesigns(dir: string): void {
	const app = join(dir, 'app');
	const patch = (file: string, edits: readonly (readonly [string, string])[]): void => {
		let text = readFileSync(join(app, file), 'utf8');
		for (const [from, to] of edits) {
			if (text.includes(to)) continue;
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
		['  function refreshCatalog() {\n', `${KEEP_INSTALLED}  function refreshCatalog() {\n`],
		['catalog.error = null; catalog.revision++;', 'catalog.error = null; catalog.revision++; keepInstalled(entries);'],
		['updateClock(); syncRotation();\n})();', 'updateClock(); syncRotation();\n  if (window.tizen) refreshCatalog();\n})();'],
	]);
	patch('index.html', [
		['<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="designs.css">'],
		['<script src="device.js"></script>', '<script src="design.js"></script>\n<script src="device.js"></script>'],
	]);
	copyFileSync(new URL('./designs.html', import.meta.url), join(app, 'designs.html'));
	// Styles someone has changed are theirs, so only an untouched file is replaced.
	const styles = join(app, 'designs.css');
	const record = join(dir, '.local/designs.css');
	const current = existsSync(styles) ? readFileSync(styles) : undefined;
	const isUntouched =
		!current ||
		(existsSync(record)
			? current.equals(readFileSync(record))
			: createHash('sha256').update(current).digest('hex') === FIRST_STYLES);
	if (isUntouched) {
		mkdirSync(join(dir, '.local'), {recursive: true, mode: 0o700});
		for (const file of [styles, record]) copyFileSync(new URL('./designs.css', import.meta.url), file);
	}
	if (!existsSync(join(app, 'design.js'))) chooseDesign(dir, DESIGNS[0].id);
}

// The one file that says which design is on. `?design=<id>` previews another without choosing it.
export function chooseDesign(dir: string, id: string): void {
	const file = join(dir, 'app/design.js');
	const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
	const chosen = /chosen = '[a-z]+'/;
	// Switching keeps any change already made to the designs in this file.
	if (chosen.test(text)) return writeFileSync(file, text.replace(chosen, `chosen = '${id}'`));
	writeFileSync(
		file,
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
		// Only our copy has this file, so another CleanFrame on the same port does not count.
		const response = await fetch(`${PREVIEW_URL}design.js`, {signal: AbortSignal.timeout(1000)});
		return (await response.text()).includes('TV_DESIGN');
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
		description: 'Make your own Samsung or Android TV home screen and put it on your TV',
		argumentHint: '[install, undo, or what you want to change]',
		handler: async ({args, exec, ui}) => {
			const request = args.trim();
			// shortcut: macOS and Linux only, add Windows when someone needs it.
			const openUrl = async (url: string): Promise<void> => {
				const opened = await exec({command: process.platform === 'darwin' ? 'open' : 'xdg-open', args: [url]}).catch(() => undefined);
				if (opened?.code !== 0) ui.notify(`Open ${url} in your browser.`);
			};
			try {
				if (request === 'undo') return {message: await undoAndroidTv(dir, exec, ui)};
				const isNew = !existsSync(dir);
				if (isNew) {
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
				} else {
					try {
						addDesigns(dir);
					} catch (error) {
						ui.notify(`Your copy in ${dir} has its own changes, so it was not updated. ${(error as Error).message}`);
					}
				}
				if (request === 'install' && !isNew) return {message: await putOnTv(dir, exec, ui, openUrl)};
				const problem = await startPreview();
				if (problem)
					return {
						message: `The preview did not start. It needs Python 3.10 or newer and port 4795 free. Details: ${problem}`,
					};
				await openUrl(GALLERY_URL);
				const choice = await ui.select({
					title: 'Which design do you want? They are all open in your browser.',
					options: DESIGNS.map(({name, about}) => ({label: name, description: about})),
				});
				const design = DESIGNS.find(({name}) => name === choice);
				if (!design) return {message: 'No design picked. Type /tv when you want to choose one.'};
				chooseDesign(dir, design.id);
				if (request && request !== 'install') return {prompt: buildPrompt(dir, request)};
				const change = 'Change something first';
				const next =
					request === 'install'
						? undefined
						: await ui.select({
								title: `${design.name} is ready. What next?`,
								options: [
									{label: 'Put it on my TV', description: 'Finds your TV, connects and installs it'},
									{label: change, description: 'Tell Command Code which apps and look you want'},
								],
							});
				if (next === change) return {prompt: buildPrompt(dir, '')};
				if (!next && request !== 'install')
					return {message: `${design.name} is picked. Type /tv install to put it on your TV.`};
				return {message: await putOnTv(dir, exec, ui, openUrl)};
			} catch (error) {
				return {message: `/tv stopped: ${(error as Error).message}`};
			}
		},
	});
}
