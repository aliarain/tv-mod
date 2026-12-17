import {createHash} from 'node:crypto';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {connect as openSocket} from 'node:net';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {download, plain, type Exec, type Tv, type Ui} from './shared.ts';

const ANDROID_URL = 'https://dl.google.com/android/repository';
const APP = 'dev.tvmod.home';
const ACTIVITY = `${APP}/.MainActivity`;
const WEB = `/sdcard/Android/data/${APP}/files/web`;

// Google's own home screens, and the setup app that takes the Home button when they are off.
const STOCK_HOMES = [
	'com.google.android.apps.tv.launcherx',
	'com.google.android.tvlauncher',
	'com.google.android.leanbacklauncher',
];
const SETUP_APP = 'com.google.android.tungsten.setupwraith';

// Promotions only. Nothing here plays video, casts, or runs the TV. Names from github.com/mihirgupta0900/tv-home.
const JUNK = new Map([
	['android.autoinstalls.config.google.gtvpai', 'promoted app installer'],
	['com.google.android.feedback', 'Google feedback'],
	['com.tcl.messagebox', 'TCL promo messages'],
	['com.tcl.esticker', 'TCL on-screen stickers'],
	['com.tcl.partnercustomizer', 'TCL partner promos'],
	['com.tcl.channelplus', 'TCL Channel'],
	['com.tcl.waterfall.overseas', 'TCL content tab'],
	['com.tcl.hotelmenu', 'TCL hotel mode'],
]);

type Undo = {home?: string; disabled: string[]};

const undoFile = (dir: string): string => join(dir, '.local/android-undo.json');

function readUndo(dir: string): Record<string, Undo> {
	return existsSync(undoFile(dir)) ? JSON.parse(readFileSync(undoFile(dir), 'utf8')) : {};
}

function writeUndo(dir: string, undo: Record<string, Undo>): void {
	mkdirSync(join(dir, '.local'), {recursive: true, mode: 0o700});
	writeFileSync(undoFile(dir), JSON.stringify(undo, null, 2), {mode: 0o600});
}

const isOpen = (host: string, port: number): Promise<boolean> =>
	new Promise(resolve => {
		const socket = openSocket({host, port, timeout: 1500});
		const finish = (answer: boolean) => () => {
			socket.destroy();
			resolve(answer);
		};
		socket.on('connect', finish(true)).on('error', finish(false)).on('timeout', finish(false));
	});

// 6466 is the Android TV remote service, which phones and speakers do not have.
export async function askAndroidTv(host: string, localIp: string): Promise<Tv | undefined> {
	if (!(await Promise.all([isOpen(host, 6466), isOpen(host, 5555)])).includes(true)) return undefined;
	let name = '';
	try {
		const response = await fetch(`http://${host}:8008/setup/eureka_info?params=name`, {signal: AbortSignal.timeout(2000)});
		name = plain(((await response.json()) as {name?: unknown}).name);
	} catch {
		// Not every TV shares its name.
	}
	return {host, localIp, name: name || 'Android TV', isAndroid: true, isDeveloperOn: true};
}

async function getAdb(dir: string, exec: Exec): Promise<string> {
	const own = join(dir, '.local/platform-tools/adb');
	const installed = join(homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk', 'platform-tools/adb');
	for (const command of ['adb', installed, own])
		if ((await exec({command, args: ['version']}).catch(() => undefined))?.code === 0) return command;
	const list = await (await download(`${ANDROID_URL}/repository2-3.xml`)).text();
	const entry = list.split('<remotePackage ').find(part => part.startsWith('path="platform-tools"') && part.includes('ref="channel-0"')) ?? '';
	const archive = entry.split('<archive>').find(part => part.includes(`<host-os>${process.platform === 'darwin' ? 'macosx' : 'linux'}<`)) ?? '';
	const file = /<url>(platform-tools_[\w.-]+\.zip)<\/url>/.exec(archive)?.[1];
	// Google publishes only SHA-1 here. The list and the file both come over HTTPS.
	const checksum = /<checksum type="sha1">([0-9a-f]{40})</.exec(archive)?.[1];
	if (!file || !checksum) throw new Error("Google's adb tool was not in its download list");
	const zip = Buffer.from(await (await download(`${ANDROID_URL}/${file}`)).arrayBuffer());
	if (createHash('sha1').update(zip).digest('hex') !== checksum)
		throw new Error("Google's adb tool did not match its checksum, so it was not used");
	mkdirSync(join(dir, '.local'), {recursive: true, mode: 0o700});
	const unpacked = mkdtempSync(join(dir, '.local/unpack-'));
	try {
		writeFileSync(join(unpacked, 'adb.zip'), zip);
		const result = await exec({command: 'python3', args: ['-I', '-m', 'zipfile', '-e', join(unpacked, 'adb.zip'), unpacked]});
		if (result.code !== 0) throw new Error(`could not unpack Google's adb tool: ${result.stderr.trim()}`);
		chmodSync(join(unpacked, 'platform-tools/adb'), 0o755);
		rmSync(join(dir, '.local/platform-tools'), {recursive: true, force: true});
		renameSync(join(unpacked, 'platform-tools'), join(dir, '.local/platform-tools'));
	} finally {
		rmSync(unpacked, {recursive: true, force: true});
	}
	return own;
}

// The TV's current wireless debugging address, which changes every time it is turned on.
export function readWirelessAddress(output: string, host: string): string | undefined {
	return [...output.matchAll(/_adb-tls-connect\._tcp\.?\s+(\d+\.\d+\.\d+\.\d+):(\d+)/g)]
		.filter(([, address]) => address === host)
		.map(([, address, port]) => `${address}:${port}`)[0];
}

type Device = {name: string; run: (...args: string[]) => Promise<string>; shell: (...args: string[]) => Promise<string>};

// Returns the connected TV, or what the person has to do first.
async function connect(adb: string, tv: Tv, exec: Exec): Promise<Device | string> {
	const call = async (...args: string[]) => {
		const {stdout, stderr, code} = await exec({command: adb, args, signal: AbortSignal.timeout(180_000)});
		return {text: `${stdout}\n${stderr}`.trim(), code};
	};
	const serial = readWirelessAddress((await call('mdns', 'services')).text, tv.host) ?? `${tv.host}:5555`;
	const answer = (await call('connect', serial)).text;
	const state = (await call('-s', serial, 'get-state')).text;
	if (/unauthorized|authenticat/i.test(answer + state))
		return 'The TV is asking "Allow USB debugging?". Tick "Always allow", then choose Allow.';
	if (!/^device$/m.test(state)) {
		if (/no route to host/i.test(answer) && process.platform === 'darwin')
			return 'This Mac blocked the connection. Allow your terminal in System Settings, Privacy & Security, Local Network.';
		return 'The TV did not let this computer in yet.';
	}
	const run = async (...args: string[]): Promise<string> => {
		const {text, code} = await call('-s', serial, ...args);
		if (code !== 0) throw new Error(`the TV refused "${args.slice(0, 3).join(' ')}": ${text.slice(-200)}`);
		return text;
	};
	const shell = (...args: string[]) => run('shell', ...args);
	const features = await shell('pm', 'list', 'features');
	if (/amazon\.hardware\.fire_tv/.test(features)) throw new Error('this is a Fire TV, which does not allow other home screens');
	if (!/android\.software\.leanback/.test(features)) throw new Error('this Android device is not a TV, so nothing was changed on it');
	return {name: plain(await shell('getprop', 'ro.product.model')) || tv.name, run, shell};
}

async function pair(adb: string, tv: Tv, exec: Exec, ui: Ui): Promise<void> {
	const port = (await ui.input({title: 'On the TV choose "Pair device with pairing code". Type the number after the : in its address', placeholder: '37123'}))?.trim() ?? '';
	const code = (await ui.input({title: 'The 6-digit pairing code on the TV', placeholder: '123456'}))?.trim() ?? '';
	if (!/^\d{4,5}$/.test(port) || !/^\d{6}$/.test(code)) return ui.notify('That needs a port like 37123 and a 6-digit code.');
	const {stdout, stderr} = await exec({command: adb, args: ['pair', `${tv.host}:${port}`, code], signal: AbortSignal.timeout(30_000)});
	ui.notify(/successfully paired/i.test(stdout) ? '✓ Paired with the TV.' : `Pairing did not work: ${plain(stdout + stderr)}`);
}

async function connectWithHelp(adb: string, tv: Tv, exec: Exec, ui: Ui): Promise<Device | undefined> {
	ui.setStatus(`Connecting to ${tv.name}...`);
	for (;;) {
		const answer = await connect(adb, tv, exec);
		if (typeof answer !== 'string') {
			ui.notify(`✓ Connected to ${answer.name}`);
			return answer;
		}
		ui.notify(
			'On your TV:\n1. Open Settings, System, About. Press OK on "Android TV OS build" (or "Build") 7 times.\n2. Go back to System, Developer options.\n3. Turn on USB debugging. If there is also "Wireless debugging", turn that on too.\n4. When the TV asks to allow debugging, tick "Always allow" and choose Allow.',
		);
		const next = await ui.select({
			title: answer,
			options: [
				{label: 'Done, check again', description: 'Try to connect once more'},
				{label: 'Use a pairing code', description: 'For TVs with Wireless debugging, such as Chromecast with Google TV'},
				{label: 'Not now', description: 'Keep the design in the browser'},
			],
		});
		if (next === 'Use a pairing code') await pair(adb, tv, exec, ui);
		else if (next !== 'Done, check again') return undefined;
	}
}

const readHome = async ({shell}: Device): Promise<string> =>
	(await shell('cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME'))
		.split('\n')
		.map(line => line.trim())
		.findLast(line => /^[\w.]+\/[\w.]+$/.test(line)) ?? '';

export async function putOnAndroidTv(dir: string, exec: Exec, ui: Ui, tv: Tv): Promise<string> {
	const step = (text: string): void => {
		ui.notify(text);
		ui.setStatus(text);
	};
	const adb = await getAdb(dir, exec);
	const device = await connectWithHelp(adb, tv, exec, ui);
	if (!device) return 'Stopped. Nothing was changed on the TV. Type /tv install when you are ready.';
	const {name, run, shell} = device;

	step('Building your home screen...');
	const web = join(dir, '.local/android/web');
	const built = await exec({command: 'python3', args: [fileURLToPath(new URL('./android/stage.py', import.meta.url)), dir, web]});
	if (built.code !== 0) return `Could not build the home screen: ${(built.stderr || built.stdout).trim().slice(-300)}`;

	step(`Installing on ${name}...`);
	const apk = fileURLToPath(new URL('./android/home.apk', import.meta.url));
	const installed = await run('install', '-r', apk);
	if (!/^Success/m.test(installed)) return `It did not install. The TV said: ${installed.slice(-200)}`;
	// The first start makes the app's own folder, so its files belong to it.
	await shell('am', 'start', '-n', ACTIVITY);
	await shell('rm', '-rf', WEB);
	await run('push', web, `/sdcard/Android/data/${APP}/files/`);
	await shell('am', 'force-stop', APP);
	await shell('am', 'start', '-n', ACTIVITY);
	await new Promise(resolve => setTimeout(resolve, 2000));
	if (!(await shell('pidof', APP).catch(() => ''))) return 'It installed, but it closed by itself. Your TV was not changed in any other way.';

	const undo = readUndo(dir);
	const record = (undo[tv.host] ??= {disabled: []});
	writeUndo(dir, undo);
	// Written down before it happens, so a lost connection can still be undone.
	const turnOff = async (app: string): Promise<void> => {
		if (!record.disabled.includes(app)) record.disabled.push(app);
		writeUndo(dir, undo);
		await shell('pm', 'disable-user', '--user', '0', app);
	};
	const active = new Set((await shell('pm', 'list', 'packages', '-e')).split('\n').map(line => line.trim().replace('package:', '')));
	const before = await readHome(device);
	let isHome = before.startsWith(`${APP}/`);
	if (!isHome) {
		const choice = await ui.select({
			title: `It is open on ${name}. Should the Home button open it too?`,
			options: [
				{label: 'Yes, make it my home screen', description: 'Turns off the old home screen. /tv undo brings it back'},
				{label: 'No, just an app', description: 'Open it from the app list as My Home'},
			],
		});
		if (choice?.startsWith('Yes')) {
			record.home = before;
			writeUndo(dir, undo);
			await shell('cmd', 'package', 'set-home-activity', '--user', '0', ACTIVITY).catch(() => '');
			if (!(await readHome(device)).startsWith(`${APP}/`)) {
				for (const app of [...STOCK_HOMES, SETUP_APP]) if (active.has(app)) await turnOff(app);
				await shell('cmd', 'package', 'set-home-activity', '--user', '0', ACTIVITY).catch(() => '');
			}
			isHome = (await readHome(device)).startsWith(`${APP}/`);
			if (!isHome) ui.notify('The TV kept its own Home button. If it asks which home screen to use, choose My Home.');
		}
	}
	const junk = [...JUNK].filter(([app]) => active.has(app));
	if (junk.length) {
		const choice = await ui.select({
			title: `Turn off ${junk.length} promo apps? ${junk.map(([, about]) => about).join(', ')}`,
			options: [
				{label: 'Yes, turn them off', description: 'Nothing is deleted. /tv undo brings them back'},
				{label: 'No, keep them', description: 'Leave them as they are'},
			],
		});
		if (choice?.startsWith('Yes')) for (const [app] of junk) await turnOff(app);
	}
	if (isHome) await shell('input', 'keyevent', 'KEYCODE_HOME');
	return `✓ Your home screen is on ${name}. ${isHome ? 'Press Home on the remote to open it.' : 'Find it in the app list as My Home.'} To put everything back, type /tv undo.`;
}

export async function undoAndroidTv(dir: string, exec: Exec, ui: Ui): Promise<string> {
	const undo = readUndo(dir);
	const hosts = Object.keys(undo);
	if (!hosts.length) return 'There is nothing to undo on an Android TV. On a Samsung TV, delete CleanFrame from the app list.';
	const host = hosts.length === 1 ? hosts[0] : await ui.select({title: 'Which TV?', options: hosts.map(label => ({label, description: 'Put this TV back'}))});
	if (!host) return 'Stopped. Nothing was changed.';
	try {
		const tv: Tv = {host, localIp: '', name: 'your TV', isAndroid: true, isDeveloperOn: true};
		const device = await connectWithHelp(await getAdb(dir, exec), tv, exec, ui);
		if (!device) return 'Stopped. Nothing was changed.';
		const {disabled, home} = undo[host];
		const failed: string[] = [];
		for (const app of disabled) await device.shell('pm', 'enable', app).catch(() => failed.push(app));
		// Our app goes last, and only once the old home screen is back.
		if (failed.length) return `Could not turn these back on: ${failed.join(', ')}. Type /tv undo to try again.`;
		if (home) await device.shell('cmd', 'package', 'set-home-activity', '--user', '0', home).catch(() => '');
		await device.run('uninstall', APP).catch(() => '');
		delete undo[host];
		writeUndo(dir, undo);
		await device.shell('input', 'keyevent', 'KEYCODE_HOME');
		return `✓ ${device.name} is back to how it was.`;
	} finally {
		ui.setStatus(null);
	}
}
