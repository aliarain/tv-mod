import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import mod, {applyListLook, buildPrompt} from './index.ts';

test('the prompt carries the request and keeps the TV safety rules', () => {
	const prompt = buildPrompt('/x', 'dark dock, only Netflix');
	assert.match(prompt, /What I want: dark dock, only Netflix/);
	assert.match(prompt, /Ask me before every command that contacts the TV/);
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

test('the List look refuses to patch code it does not recognise', () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	mkdirSync(join(dir, 'app'));
	writeFileSync(join(dir, 'app/main.js'), 'something else');
	assert.throws(() => applyListLook(dir), /CleanFrame changed/);
});
