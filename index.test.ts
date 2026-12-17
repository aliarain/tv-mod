import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {DESIGNS} from './designs.ts';
import mod, {addDesigns, buildPrompt, chooseDesign} from './index.ts';

test('the prompt carries the request and keeps the TV safety rules', () => {
	const prompt = buildPrompt('/x', 'dark dock, only Netflix');
	assert.match(prompt, /What I want to change: dark dock, only Netflix/);
	assert.match(prompt, /Do not run commands that contact the TV/);
	assert.match(prompt, /Do not change the TV's Home button/);
	assert.match(buildPrompt('/x', ''), /First ask me/);
});

test('a failed download stops with a message and never starts the agent', async () => {
	process.env.HOME = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	const dir = join(process.env.HOME, 'cleanframe-tv');
	let handler: any;
	mod({addCommand: (command: any) => (handler = command.handler)} as any);
	const result = await handler({
		args: '',
		ui: {toast() {}},
		exec: async ({args}: any) => {
			mkdirSync(args.at(-1));
			return {code: 128, stdout: '', stderr: 'no network'};
		},
	});
	assert.deepEqual(result, {message: 'Could not download CleanFrame: no network'});
	assert.equal(existsSync(dir), false, 'a half download must not look finished');
});

test('the designs refuse to patch code it does not recognise', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	mkdirSync(join(dir, 'app'));
	writeFileSync(join(dir, 'app/main.js'), 'something else');
	assert.throws(() => addDesigns(dir), /CleanFrame changed/);
});

test('updating keeps styles the person changed and replaces untouched ones', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	mkdirSync(join(dir, 'app'));
	const styles = join(dir, 'app/designs.css');
	writeFileSync(join(dir, 'app/index.html'), '<link rel="stylesheet" href="style.css">\n<script src="device.js"></script>');
	writeFileSync(
		join(dir, 'app/main.js'),
		`var KEY = 'cleanframe.home.v1'
    }\n    return null;\n  }\n  function clean(
row.className = 'ph-row k-' + it.kind
  function refreshCatalog() {
catalog.error = null; catalog.revision++;
updateClock(); syncRotation();\n})();`,
	);
	addDesigns(dir);
	writeFileSync(join(dir, '.local/designs.css'), 'old');
	writeFileSync(styles, 'old');
	addDesigns(dir);
	assert.notEqual(readFileSync(styles, 'utf8'), 'old');
	writeFileSync(styles, 'mine');
	addDesigns(dir);
	assert.equal(readFileSync(styles, 'utf8'), 'mine');
});

test('the chosen design is the one the page loads, and ?design= only previews', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	mkdirSync(join(dir, 'app'));
	const load = (search: string) => {
		const page: any = {};
		const code = readFileSync(join(dir, 'app/design.js'), 'utf8');
		new Function('window', 'location', 'document', code)(page, {search}, {documentElement: {}});
		return page.TV_DESIGN.id;
	};
	for (const {id} of DESIGNS) {
		chooseDesign(dir, id);
		assert.equal(load(''), id);
	}
	assert.equal(load('?design=paper'), 'paper');
	assert.equal(load('?design=nope'), DESIGNS.at(-1)?.id);
});

test('every design shows the app logos', () => {
	for (const {look} of DESIGNS) assert.notEqual(look.apps, 'text');
});
