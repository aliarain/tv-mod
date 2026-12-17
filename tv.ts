import {createHash, randomInt, X509Certificate} from 'node:crypto';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {isIPv4} from 'node:net';
import {networkInterfaces} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

type Exec = (call: {
	command: string;
	args?: string[];
	cwd?: string;
	signal?: AbortSignal;
}) => Promise<{stdout: string; stderr: string; code: number | null}>;

type Ui = {
	select(question: {title: string; options: {label: string; description: string}[]}): Promise<string | undefined>;
	input(question: {title: string; placeholder?: string}): Promise<string | undefined>;
	notify(message: string): void;
	setStatus(text: string | null): unknown;
};

export type Tv = {host: string; localIp: string; name: string; isDeveloperOn: boolean; allowedIp?: string};

type Session = {accessToken: string; userId: string};

// Samsung's own servers, and the files and sign-in their developer tools use.
// Source: https://github.com/Samsung/tizen-agent-skills (Apache-2.0).
const TOOLS_URL = 'https://download.tizen.org/sdk/tizenstudio/official';
const CERTIFICATE_URL = 'https://svdca.samsungqbe.com/apis';
const CA_URL =
	'https://raw.githubusercontent.com/Samsung/tizen-agent-skills/a9ea3ee18fb240a62a3d083137cbe918b686e066/tizen-sdk-skills/common/assets/samsung-tv-ca';
const SIGN_IN_URL = 'https://account.samsung.com/mobile/account/check.do?serviceID=v285zxnl3h&actionID=StartOAuth2&accessToken=Y';
const SIGN_IN_PATH = '/signin/callback';
const SIGN_IN_MS = 300_000;

// TV names come from the network, so keep only plain text.
const plain = (value: unknown): string =>
	String(value ?? '')
		.replace(/[^\p{L}\p{N} .,_()[\]'-]/gu, '')
		.trim()
		.slice(0, 60);

async function download(url: string, init?: RequestInit): Promise<Response> {
	const response = await fetch(url, {signal: AbortSignal.timeout(120_000), ...init});
	if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
	return response;
}

export async function askTv(host: string, localIp: string, port = 8001): Promise<Tv | undefined> {
	try {
		const response = await fetch(`http://${host}:${port}/api/v2/`, {signal: AbortSignal.timeout(2500)});
		const {device} = (await response.json()) as {device?: Record<string, unknown>};
		if (!/samsung/i.test(String(device?.type))) return undefined;
		return {
			host,
			localIp,
			name: plain(device?.name) || plain(device?.modelName) || host,
			// Some models leave this out, so only a clear "0" counts as off.
			isDeveloperOn: String(device?.developerMode) !== '0',
			allowedIp: device?.developerIP ? String(device.developerIP) : undefined,
		};
	} catch {
		return undefined;
	}
}

function localAddresses(): string[] {
	return Object.values(networkInterfaces())
		.flatMap(list => list ?? [])
		.filter(({family, internal, netmask}) => family === 'IPv4' && !internal && netmask !== '255.255.255.255')
		.map(({address}) => address);
}

// shortcut: looks at the 254 nearest addresses, read the real netmask if a bigger home network needs it.
async function findTvs(): Promise<Tv[]> {
	const asks = localAddresses().flatMap(localIp => {
		const prefix = localIp.slice(0, localIp.lastIndexOf('.') + 1);
		return Array.from({length: 254}, (_, i) => askTv(prefix + (i + 1), localIp));
	});
	const found = (await Promise.all(asks)).filter(tv => tv !== undefined);
	return [...new Map(found.map(tv => [tv.host, tv])).values()];
}

export function readCapability(output: string): Record<string, string> {
	return Object.fromEntries([...output.matchAll(/^\s*(\w+)\s*[:=]\s*(.+?)\s*$/gm)].map(([, key, value]) => [key, value]));
}

async function getSdb(dir: string, exec: Exec): Promise<string> {
	const sdb = join(dir, '.local/tv-tools/tools/sdb');
	if (existsSync(sdb)) return sdb;
	const platform = process.platform === 'darwin' ? 'macos-64' : 'ubuntu-64';
	const list = await (await download(`${TOOLS_URL}/pkg_list_${platform}`)).text();
	const entry = list.split(/\r?\n\s*\r?\n/).find(block => /^Package\s*:\s*sdb\s*$/m.test(block)) ?? '';
	const path = /^Path\s*:\s*(\/binary\/sdb_[\w.-]+\.zip)\s*$/m.exec(entry)?.[1];
	const checksum = /^SHA256\s*:\s*([0-9a-f]{64})\s*$/im.exec(entry)?.[1];
	if (!path || !checksum) throw new Error("Samsung's connection tool was not in its download list");
	const zip = Buffer.from(await (await download(TOOLS_URL + path)).arrayBuffer());
	if (createHash('sha256').update(zip).digest('hex') !== checksum.toLowerCase())
		throw new Error("Samsung's connection tool did not match its checksum, so it was not used");
	mkdirSync(join(dir, '.local/tv-tools/tools'), {recursive: true, mode: 0o700});
	const unpacked = mkdtempSync(join(dir, '.local/unpack-'));
	try {
		writeFileSync(join(unpacked, 'sdb.zip'), zip);
		const result = await exec({command: 'python3', args: ['-I', '-m', 'zipfile', '-e', join(unpacked, 'sdb.zip'), unpacked]});
		if (result.code !== 0) throw new Error(`could not unpack Samsung's connection tool: ${result.stderr.trim()}`);
		chmodSync(join(unpacked, 'data/tools/sdb'), 0o755);
		renameSync(join(unpacked, 'data/tools/sdb'), sdb);
	} finally {
		rmSync(unpacked, {recursive: true, force: true});
	}
	return sdb;
}

// Connected means the TV answered a question, not only that a port opened.
async function connect(sdb: string, host: string, exec: Exec): Promise<{version: string; duid: string}> {
	const serial = `${host}:26101`;
	const run = async (...args: string[]): Promise<string> => {
		const {stdout, stderr} = await exec({command: sdb, args, signal: AbortSignal.timeout(30_000)});
		return `${stdout}\n${stderr}`;
	};
	const answer = await run('connect', serial);
	if (!/connected to /i.test(answer) || /fail|unable|refused/i.test(answer))
		throw new Error(`the TV did not accept the connection (${plain(answer)})`);
	const about = readCapability(await run('-s', serial, 'capability'));
	if (!about.platform_version) throw new Error('the TV connected but did not answer');
	const isSecure = /^(enabled|true|yes|1)$/i.test(about.secure_protocol ?? '');
	const command = isSecure
		? ['0', about.product_version === '1.0' ? 'getduidgadget' : 'getduid']
		: ['/opt/etc/duid-gadget', '2.0'];
	const duid = (await run('-s', serial, 'shell', ...command)).trim().split(/\s+/).at(-1) ?? '';
	if (!/^[A-Za-z0-9#.+/=_-]{6,128}$/.test(duid)) throw new Error('the TV did not give its device ID');
	return {version: plain(about.platform_version), duid};
}

// The person signs in on Samsung's own page. Only the short-lived pass comes back, and it is never saved.
export async function signIn(openUrl: (url: string) => Promise<void>, timeoutMs = SIGN_IN_MS): Promise<Session> {
	const server = createServer();
	let timer: NodeJS.Timeout | undefined;
	try {
		const port = await new Promise<number>((resolve, reject) => {
			let next = 4794;
			server.on('error', () => (++next < 4814 ? server.listen(next, '127.0.0.1') : reject(new Error('ports 4794 to 4813 are all in use'))));
			server.on('listening', () => resolve(next));
			server.listen(next, '127.0.0.1');
		});
		const session = new Promise<Session>((resolve, reject) => {
			timer = setTimeout(() => reject(new Error('the Samsung sign-in was not finished in time')), timeoutMs);
			server.on('request', async (request, response) => {
				const url = new URL(request.url ?? '/', 'http://localhost');
				if (url.pathname !== SIGN_IN_PATH) return void response.writeHead(404).end();
				let body = '';
				for await (const chunk of request) if (body.length < 100_000) body += chunk;
				response.setHeader('Content-Type', 'text/html; charset=utf-8');
				try {
					const posted = /(?:^|&)code=([^&]*)/.exec(body)?.[1];
					const reply = JSON.parse(posted ? decodeURIComponent(posted) : (url.searchParams.get('code') ?? ''));
					if (!reply.access_token || !reply.userId) throw new Error('incomplete');
					response.end('<h1>Signed in</h1><p>You can close this tab and go back to Command Code.</p>');
					resolve({accessToken: String(reply.access_token), userId: String(reply.userId)});
				} catch {
					response.writeHead(400).end('<h1>Sign-in did not work</h1><p>Type /tv install to try again.</p>');
					reject(new Error('Samsung did not return a sign-in'));
				}
			});
		});
		session.catch(() => {});
		await openUrl(`${SIGN_IN_URL}&redirect_uri=${encodeURIComponent(`http://localhost:${port}${SIGN_IN_PATH}`)}`);
		return await session;
	} finally {
		clearTimeout(timer);
		server.close();
		server.closeIdleConnections();
	}
}

const isCurrent = (file: string): boolean =>
	existsSync(file) && Date.parse(new X509Certificate(readFileSync(file)).validTo) > Date.now() + 86_400_000;

// Makes the two certificates a Samsung TV asks for, and keeps them for later updates.
export async function getCertificates(
	dir: string,
	duid: string,
	exec: Exec,
	startSignIn: () => Promise<Session>,
): Promise<void> {
	const folder = join(dir, '.local/samsung');
	mkdirSync(folder, {recursive: true, mode: 0o700});
	const file = (name: string): string => join(folder, name);
	for (const [name, source] of [
		['author-ca.pem', 'vd_tizen_dev_author_ca.cer'],
		['distributor-ca.pem', 'vd_tizen_dev_public2.crt'],
	] as const)
		if (!existsSync(file(name))) writeFileSync(file(name), firstCertificate(await (await download(`${CA_URL}/${source}`)).text()));

	const isAuthorReady = isCurrent(file('author.pem'));
	const isTvReady =
		isCurrent(file('distributor.pem')) && existsSync(file('duid')) && readFileSync(file('duid'), 'utf8') === duid;
	if (isAuthorReady && isTvReady) return;
	const session = await startSignIn();

	const request = async (kind: 'author' | 'distributor', config: string[]): Promise<string> => {
		writeFileSync(file(`${kind}.cnf`), ['[req]', 'prompt = no', 'distinguished_name = dn', ...config, ''].join('\n'));
		// An expired certificate is renewed with the same key, so the TV still sees the same author.
		const steps = [['req', '-new', '-sha512', '-config', file(`${kind}.cnf`), '-key', file(`${kind}.key`), '-out', file(`${kind}.csr`)]];
		if (!existsSync(file(`${kind}.key`))) steps.unshift(['genrsa', '-out', file(`${kind}.key`), '2048']);
		for (const args of steps) {
			const {code, stderr} = await exec({command: 'openssl', args});
			if (code !== 0) throw new Error(`openssl ${args[0]} failed: ${stderr.trim().slice(-300)}`);
		}
		chmodSync(file(`${kind}.key`), 0o600);
		return readFileSync(file(`${kind}.csr`), 'utf8');
	};
	const post = async (path: string, csr: string, extra: Record<string, string> = {}): Promise<string> => {
		const form = new FormData();
		const fields = {access_token: session.accessToken, user_id: session.userId, ...extra, platform: 'VD'};
		for (const [name, value] of Object.entries(fields)) form.append(name, value);
		form.append('csr', new Blob([csr]), 'request.csr');
		return (await download(`${CERTIFICATE_URL}/${path}`, {method: 'POST', body: form})).text();
	};
	if (!isAuthorReady) {
		const csr = await request('author', ['[dn]', 'CN = tv-mod']);
		writeFileSync(file('author.pem'), firstCertificate(await post('v3/authors', csr)));
	}
	const csr = await request('distributor', [
		'req_extensions = v3_req',
		'[dn]',
		'CN = TizenSDK',
		'[v3_req]',
		'subjectAltName = @names',
		'[names]',
		'URI.1 = URN:tizen:packageid=',
		`URI.2 = URN:tizen:deviceid=${duid}`,
	]);
	const level = {privilege_level: 'public', developer_type: 'Individual'};
	// Samsung registers the TV on v1, then signs on v3.
	await post('v1/distributors', csr, level);
	writeFileSync(file('distributor.pem'), firstCertificate(await post('v3/distributors', csr, level)));
	writeFileSync(file('duid'), duid);
}

function firstCertificate(text: string): string {
	const pem = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(text)?.[0];
	if (!pem) throw new Error('Samsung did not return a certificate');
	return `${pem}\n`;
}

// Gives this person's app its own ID. Returns false when they already have their own signing setup.
export function prepareIdentity(dir: string): boolean {
	const path = join(dir, '.local/signing.json');
	if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')).profile === 'tv-mod';
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const id = Array.from({length: 10}, () => letters[randomInt(letters.length)]).join('');
	mkdirSync(join(dir, '.local'), {recursive: true, mode: 0o700});
	writeFileSync(
		path,
		JSON.stringify({sdk_path: '.local/tv-tools', profile: 'tv-mod', package_id: id, app_id: `${id}.CleanFrame`}, null, 2),
		{mode: 0o600},
	);
	return true;
}

export function explainFailure(output: string): string {
	if (/not valid yet|expired/i.test(output)) return "The TV's clock looks wrong. Set its date and time, then type /tv install.";
	if (/certificate not match|different certificate|118,? ?-1[12]|11801[12]/i.test(output))
		return 'An older copy signed by someone else is on the TV. Delete CleanFrame from the TV’s app list, then type /tv install.';
	if (/118,? ?-(4|19)\b/.test(output)) return "This TV's Tizen version is too old for CleanFrame.";
	return `The TV said: ${output.trim().split('\n').slice(-3).join(' ').slice(-300)}`;
}

async function chooseTv(ui: Ui): Promise<Tv | undefined> {
	for (;;) {
		ui.setStatus('Looking for your Samsung TV...');
		const tvs = await findTvs();
		if (tvs.length === 1) return tvs[0];
		const labels = new Map(tvs.map(tv => [`${tv.name} (${tv.host})`, tv]));
		const choice = await ui.select({
			title: tvs.length
				? 'Which TV?'
				: 'No Samsung TV found. Turn the TV on (not Art Mode) and put it on the same Wi-Fi as this computer.',
			options: [
				...[...labels.keys()].map(label => ({label, description: 'Use this TV'})),
				{label: 'Look again', description: 'On a Mac, also allow your terminal under Privacy & Security, Local Network'},
				{label: 'Type its address', description: 'On the TV: Settings, Connection, Network, Network Status, IP Settings'},
				{label: 'Not now', description: 'Keep the design in the browser'},
			],
		});
		const picked = labels.get(choice ?? '');
		if (picked) return picked;
		if (choice === 'Type its address') {
			const host = (await ui.input({title: "The TV's IP address", placeholder: '192.168.1.50'}))?.trim() ?? '';
			const prefix = host.slice(0, host.lastIndexOf('.') + 1);
			const addresses = localAddresses();
			const localIp = addresses.find(address => address.startsWith(prefix)) ?? addresses[0];
			const tv = isIPv4(host) && localIp ? await askTv(host, localIp) : undefined;
			if (tv) return tv;
			ui.notify(`No Samsung TV answered at ${plain(host) || 'that address'}.`);
		} else if (choice !== 'Look again') return undefined;
	}
}

// Finds the TV, connects, makes the certificates, installs and opens the app.
export async function putOnTv(dir: string, exec: Exec, ui: Ui, openUrl: (url: string) => Promise<void>): Promise<string> {
	const stopped = 'Stopped. Your design is still in the browser. Type /tv install when you are ready.';
	let done: string | null = null;
	const step = (text: string): void => {
		ui.notify(text);
		ui.setStatus(text);
	};
	try {
		if (!prepareIdentity(dir))
			return 'You already have your own signing setup in .local/signing.json, so nothing was changed. Use `pnpm package`, then `pnpm tv:install`.';
		let tv = await chooseTv(ui);
		if (!tv) return stopped;
		const go = await ui.select({
			title: `Put your design on ${tv.name}? It is added as a normal app. Your Home button and startup stay as they are.`,
			options: [
				{label: 'Yes, put it on this TV', description: "Gets Samsung's connection tool (1 MB), then connects and installs"},
				{label: 'Not now', description: 'Keep the design in the browser'},
			],
		});
		if (!go?.startsWith('Yes')) return stopped;
		step("Getting Samsung's connection tool...");
		const sdb = await getSdb(dir, exec);
		if ((await exec({command: sdb, args: ['version']})).code !== 0)
			throw new Error(
				"Samsung's connection tool does not run on this computer. On an Apple silicon Mac, run `softwareupdate --install-rosetta` first",
			);

		let connection: Awaited<ReturnType<typeof connect>> | undefined;
		while (!connection) {
			tv = (await askTv(tv.host, tv.localIp)) ?? tv;
			let problem = 'Developer Mode is off on the TV.';
			if (tv.isDeveloperOn) {
				step(`Connecting to ${tv.name}...`);
				try {
					connection = await connect(sdb, tv.host, exec);
					break;
				} catch (error) {
					problem =
						tv.allowedIp && tv.allowedIp !== tv.localIp
							? `The TV only lets ${plain(tv.allowedIp)} in, and this computer is ${tv.localIp}.`
							: `Could not connect to ${tv.name}: ${(error as Error).message}.`;
				}
			}
			ui.notify(
				`On your TV:\n1. Open Apps, then App Settings.\n2. Press 1 2 3 4 5 on the remote (use its 123 button for numbers).\n3. Turn Developer Mode on and enter Host PC IP: ${tv.localIp}\n4. Unplug the TV for 10 seconds, plug it in and turn it on.`,
			);
			const next = await ui.select({
				title: problem,
				options: [
					{label: 'Done, check again', description: `Host PC IP on the TV must be ${tv.localIp}`},
					{label: 'Not now', description: 'Keep the design in the browser'},
				],
			});
			if (!next?.startsWith('Done')) return stopped;
		}
		step(`✓ Connected to ${tv.name} (Tizen ${connection.version})`);

		await getCertificates(dir, connection.duid, exec, async () => {
			step('Sign in to your Samsung account in the browser. Samsung needs this once to let your own app on your TV.');
			return signIn(openUrl);
		});
		step('Building your home screen...');
		const python = (...args: string[]) => exec({command: 'python3', args, cwd: dir, signal: AbortSignal.timeout(300_000)});
		const built = await python(fileURLToPath(new URL('./sign.py', import.meta.url)), dir);
		if (built.code !== 0) return `Could not build the app: ${(built.stderr || built.stdout).trim().slice(-300)}`;
		step(`Installing on ${tv.name}...`);
		const installed = await python('scripts/tv.py', 'install', '--host', tv.host);
		if (installed.code !== 0) return `It did not install. ${explainFailure(installed.stdout + installed.stderr)}`;
		writeFileSync(join(dir, '.local/device.json'), JSON.stringify({host: tv.host}), {mode: 0o600});
		const opened = await python('scripts/tv.py', 'launch', '--host', tv.host);
		done = `TV ✓ ${tv.name}`;
		return opened.code === 0
			? `✓ Your home screen is open on ${tv.name}. Find it later in the TV's app list as CleanFrame. To change it, type /tv.`
			: `✓ Installed on ${tv.name}, but it did not open by itself. Open CleanFrame from the TV's app list.`;
	} catch (error) {
		return `Stopped: ${(error as Error).message}. Type /tv install to try again.`;
	} finally {
		ui.setStatus(done);
	}
}
