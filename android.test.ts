import assert from 'node:assert/strict';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {putOnAndroidTv, readWirelessAddress, undoAndroidTv} from './android.ts';

const tv = {host: '192.0.2.9', localIp: '192.0.2.2', name: 'Living room', isAndroid: true, isDeveloperOn: true};
const STOCK = 'com.google.android.apps.tv.launcherx/.home.HomeActivity';

// A pretend Google TV that keeps its own Home button until its stock home screen is turned off.
function fakeTv({features = 'feature:android.software.leanback', isAllowed = true} = {}) {
	const calls: string[] = [];
	const off = new Set<string>();
	const state = {isAllowed, wanted: STOCK, installed: false};
	const packages = ['com.google.android.apps.tv.launcherx', 'com.google.android.tungsten.setupwraith', 'com.tcl.messagebox', 'com.netflix.ninja'];
	const answer = (text: string): string => {
		if (text === 'version' || text.startsWith('mdns')) return '';
		if (text.startsWith('connect')) return 'connected to 192.0.2.9:5555';
		if (text.endsWith('get-state')) return state.isAllowed ? 'device' : 'error: device unauthorized.';
		if (text.includes('list features')) return features;
		if (text.includes('ro.product.model')) return 'Fake TV';
		if (text.includes(' install ')) return (state.installed = true), 'Performing Streamed Install\nSuccess';
		if (text.includes(' uninstall ')) return (state.installed = false), 'Success';
		if (text.includes('pidof')) return '123';
		if (text.includes('list packages -e')) return packages.filter(app => !off.has(app)).map(app => `package:${app}`).join('\n');
		if (text.includes('set-home-activity')) return (state.wanted = text.split(' ').at(-1)!), 'Success';
		if (text.includes('resolve-activity'))
			return `priority=0\n${off.has('com.google.android.apps.tv.launcherx') || state.wanted === STOCK ? state.wanted : STOCK}`;
		if (text.includes('disable-user')) return off.add(text.split(' ').at(-1)!), '';
		if (text.includes('pm enable')) return off.delete(text.split(' ').at(-1)!), '';
		return '';
	};
	const exec = async ({command, args = []}: any) => {
		if (command !== 'adb') return {stdout: '', stderr: '', code: 0};
		const text = args.join(' ').replace('-s 192.0.2.9:5555 ', '');
		calls.push(text);
		return {stdout: answer(args.join(' ')), stderr: '', code: 0};
	};
	return {calls, off, state, exec};
}

const person = (answer: (title: string, labels: string[]) => string | undefined) => ({
	notify() {},
	setStatus() {},
	input: async () => undefined,
	select: async ({title, options}: any) => answer(title, options.map(({label}: any) => label)),
});

test('it becomes the home screen, and undo puts everything back', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	const fake = fakeTv({isAllowed: false});
	const ui = person((title, labels) => {
		if (/Allow USB debugging/.test(title)) fake.state.isAllowed = true;
		return labels[0];
	});
	assert.match(await putOnAndroidTv(dir, fake.exec, ui, tv), /^✓ Your home screen is on Fake TV.*Press Home/);
	assert.deepEqual([...fake.off].sort(), ['com.google.android.apps.tv.launcherx', 'com.google.android.tungsten.setupwraith', 'com.tcl.messagebox']);
	const installed = fake.calls.findIndex(call => call.startsWith('install'));
	const firstOff = fake.calls.findIndex(call => call.includes('disable-user'));
	assert.ok(installed >= 0 && installed < firstOff, 'the old home screen goes off only after the new one is installed');

	// A second install must not forget what the first one turned off.
	await putOnAndroidTv(dir, fake.exec, ui, tv);
	assert.equal(JSON.parse(readFileSync(join(dir, '.local/android-undo.json'), 'utf8'))[tv.host].home, STOCK);

	assert.match(await undoAndroidTv(dir, fake.exec, ui), /back to how it was/);
	assert.equal(fake.off.size, 0);
	assert.equal(fake.state.wanted, STOCK);
	assert.equal(fake.state.installed, false);
	assert.match(await undoAndroidTv(dir, fake.exec, ui), /nothing to undo/);
});

test('saying no keeps the Home button and the promo apps', async () => {
	const fake = fakeTv();
	const result = await putOnAndroidTv(mkdtempSync(join(tmpdir(), 'tv-mod-')), fake.exec, person((_, labels) => labels.find(label => label.startsWith('No'))), tv);
	assert.match(result, /app list as My Home/);
	assert.equal(fake.off.size, 0);
	assert.equal(fake.state.wanted, STOCK);
});

test('phones and Fire TVs are never changed', async () => {
	for (const features of ['feature:android.hardware.telephony', 'feature:android.software.leanback\nfeature:amazon.hardware.fire_tv']) {
		const fake = fakeTv({features});
		await assert.rejects(putOnAndroidTv(mkdtempSync(join(tmpdir(), 'tv-mod-')), fake.exec, person((_, labels) => labels[0]), tv));
		assert.ok(!fake.calls.some(call => /install|push|disable|set-home/.test(call)));
	}
});

test('the wireless address is read for this TV only', () => {
	const list = 'List of discovered mdns services\nadb-A\t_adb-tls-connect._tcp\t192.0.2.8:40001\nadb-B\t_adb-tls-connect._tcp\t192.0.2.9:40002\nadb-B\t_adb-tls-pairing._tcp\t192.0.2.9:40003\n';
	assert.equal(readWirelessAddress(list, '192.0.2.9'), '192.0.2.9:40002');
	assert.equal(readWirelessAddress(list, '192.0.2.7'), undefined);
});

test('a console that says its name over HDMI is recognised', () => {
	const ports = ['HDMI 1', 'HDMI 2 PlayStation 5', 'HDMI 3 PS5', 'HDMI 4 Xbox Series X', 'HDMI 5 Laptops5'];
	const AndroidTv = {inputs: () => JSON.stringify(ports.map(name => ({name, connected: true}))), apps: () => '[]'};
	const window: any = {AndroidTv, addEventListener() {}};
	runInNewContext(readFileSync(new URL('./android/device.js', import.meta.url), 'utf8'), {window, AndroidTv, document: {addEventListener() {}}});
	window.FrameDevice.sources((_error: unknown, list: {number: number; device: string}[]) => {
		assert.deepEqual([...list].map(({number, device}) => `${number}:${device}`), ['1:', '2:playstation', '3:playstation', '4:xbox', '5:']);
	});
});
