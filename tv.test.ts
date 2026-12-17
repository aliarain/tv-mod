import assert from 'node:assert/strict';
import {execFile, execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {addDesigns, chooseDesign} from './index.ts';
import {askTv, explainFailure, prepareIdentity, putOnTv, readCapability, signIn} from './tv.ts';

const realFetch = globalThis.fetch;
const here = fileURLToPath(new URL('.', import.meta.url));
const exec = ({command, args = [], cwd}: any): Promise<any> =>
	new Promise(resolve =>
		execFile(command, args, {cwd}, (error, stdout, stderr) =>
			resolve({stdout, stderr, code: error ? (typeof error.code === 'number' ? error.code : 1) : 0}),
		),
	);

// Stands in for Samsung's connection tool and writes down what it was asked.
const FAKE_SDB = `#!/usr/bin/env python3
import sys
from pathlib import Path
args = sys.argv[1:]
log = Path(__file__).parent / 'calls.txt'
with log.open('a') as out: out.write(' '.join(args) + '\\n')
text = ' '.join(args)
if 'capability' in text: print('secure_protocol:enabled\\nplatform_version:8.0\\nproduct_version:8.0')
elif 'getduid' in text: print('FAKETVDUID123')
elif ' push ' in text: print('1 file(s) pushed. 0 file(s) skipped.')
elif 'vd_appinstall' in text: print('install completed')
elif 'applist' in text: print(next(l.split()[-2] for l in log.read_text().splitlines() if 'vd_appinstall' in l))
elif 'execute' in text: print('... successfully launched pid = 1')
elif 'connect' in text: print('connected to ' + args[-1])
`;

function ui(answer: (title: string, labels: string[]) => string | undefined) {
	const said: string[] = [];
	const status: (string | null)[] = [];
	return {
		said,
		status,
		notify: (text: string) => void said.push(text),
		setStatus: (text: string | null) => void status.push(text),
		input: async () => undefined,
		select: async ({title, options}: any) => {
			said.push(title);
			return answer(title, options.map(({label}: any) => label));
		},
	};
}

const tvInfo = (developerMode?: string, developerIP = '') =>
	Response.json({device: {type: 'Samsung SmartTV', name: 'Frame\u001b[31m', developerMode, developerIP}});

test('a TV is recognised, and anything else on the network is not', async t => {
	t.after(() => void (globalThis.fetch = realFetch));
	globalThis.fetch = async () => tvInfo('0');
	const tv = await askTv('192.0.2.5', '192.0.2.2');
	assert.equal(tv?.isDeveloperOn, false);
	assert.doesNotMatch(tv!.name, /\u001b/, 'a TV name must not carry terminal codes');
	globalThis.fetch = async () => tvInfo(undefined);
	assert.equal((await askTv('192.0.2.5', '192.0.2.2'))?.isDeveloperOn, true, 'unknown is not off');
	globalThis.fetch = async () => Response.json({device: {type: 'printer'}});
	assert.equal(await askTv('192.0.2.6', '192.0.2.2'), undefined);
});

test('an existing signing setup is left alone, and everyone else gets their own app ID', () => {
	const own = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	mkdirSync(join(own, '.local'));
	writeFileSync(join(own, '.local/signing.json'), '{"profile":"mine"}');
	assert.equal(prepareIdentity(own), false);
	assert.equal(readFileSync(join(own, '.local/signing.json'), 'utf8'), '{"profile":"mine"}');
	const fresh = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	assert.equal(prepareIdentity(fresh), true);
	const first = readFileSync(join(fresh, '.local/signing.json'), 'utf8');
	assert.match(JSON.parse(first).app_id, /^[A-Za-z0-9]{10}\.CleanFrame$/);
	prepareIdentity(fresh);
	assert.equal(readFileSync(join(fresh, '.local/signing.json'), 'utf8'), first, 'the ID must stay the same for updates');
});

test('the Samsung sign-in gives up in time and refuses a reply without a pass', async () => {
	await assert.rejects(signIn(async () => {}, 50), /not finished in time/);
	await assert.rejects(
		signIn(async url => void (await realFetch(`${new URL(url).searchParams.get('redirect_uri')}?code={}`))),
		/did not return a sign-in/,
	);
});

test('TV answers are read and failures are explained', () => {
	assert.deepEqual(readCapability('secure_protocol:enabled\r\nplatform_version:8.0\r\n'), {
		secure_protocol: 'enabled',
		platform_version: '8.0',
	});
	assert.match(explainFailure('install failed[118, -12], reason: certificate not match'), /Delete CleanFrame/);
	assert.match(explainFailure('install failed[118, -4]'), /too old/);
	assert.match(explainFailure('install failed[9]'), /The TV said/);
});

const cleanFrame = process.env.CLEANFRAME_DIR ?? join(here, '../CleanFrame');
const isMissing = !existsSync(join(cleanFrame, 'scripts/tv.py')) && 'needs a CleanFrame v0.9.0 copy in CLEANFRAME_DIR';

test('from a TV with Developer Mode off to an installed, correctly signed app', {skip: isMissing}, async t => {
	t.after(() => void (globalThis.fetch = realFetch));
	const dir = mkdtempSync(join(tmpdir(), 'tv-mod-'));
	for (const part of ['app', 'scripts']) cpSync(join(cleanFrame, part), join(dir, part), {recursive: true});
	addDesigns(dir);
	const patched = readFileSync(join(dir, 'app/main.js'), 'utf8');
	chooseDesign(dir, 'paper');
	addDesigns(dir);
	assert.equal(readFileSync(join(dir, 'app/main.js'), 'utf8'), patched, 'updating twice must change nothing');
	assert.match(readFileSync(join(dir, 'app/design.js'), 'utf8'), /chosen = 'paper'/);

	const ca = mkdtempSync(join(tmpdir(), 'tv-mod-ca-'));
	const openssl = (...args: string[]) => execFileSync('openssl', args, {cwd: ca, stdio: 'pipe'});
	openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '30', '-subj', '/CN=Test CA');
	mkdirSync(join(ca, 'data/tools'), {recursive: true});
	writeFileSync(join(ca, 'data/tools/sdb'), FAKE_SDB);
	execFileSync('python3', ['-m', 'zipfile', '-c', 'sdb.zip', 'data/'], {cwd: ca});
	const zip = readFileSync(join(ca, 'sdb.zip'));

	let isDeveloperOn = false;
	let signIns = 0;
	let checksum = '0'.repeat(64);
	const requests: string[] = [];
	let tvHost = '';
	globalThis.fetch = async (input: any, init: any = {}) => {
		const url = String(input);
		if (url.includes(':8001/')) {
			const host = new URL(url).hostname;
			tvHost ||= host;
			if (host !== tvHost) throw new Error('nothing there');
			return tvInfo(isDeveloperOn ? '1' : '0');
		}
		if (url.includes('pkg_list_')) return new Response(`Package : sdb\nPath : /binary/sdb_1.zip\nSHA256 : ${checksum}\n\nPackage : other\n`);
		if (url.endsWith('.zip')) return new Response(zip);
		if (url.includes('samsung-tv-ca')) return new Response(readFileSync(join(ca, 'ca.pem')));
		if (url.includes('svdca.samsungqbe.com')) {
			assert.equal(init.body.get('access_token'), 'pass');
			requests.push(new URL(url).pathname);
			writeFileSync(join(ca, 'in.csr'), await init.body.get('csr').text());
			if (url.includes('distributors'))
				assert.match(openssl('req', '-in', 'in.csr', '-noout', '-text').toString(), /URN:tizen:deviceid=FAKETVDUID123/);
			openssl('x509', '-req', '-in', 'in.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-out', 'out.pem');
			return new Response(readFileSync(join(ca, 'out.pem')));
		}
		throw new Error(`unexpected request to ${url}`);
	};
	const person = () =>
		ui((title, labels) => {
			if (/Developer Mode is off/.test(title)) isDeveloperOn = true;
			return labels[0];
		});
	const openUrl = async (url: string): Promise<void> => {
		signIns++;
		const code = JSON.stringify({access_token: 'pass', userId: 'me', inputEmailID: 'x'});
		await realFetch(new URL(url).searchParams.get('redirect_uri')!, {method: 'POST', body: `code=${encodeURIComponent(code)}&state=1`});
	};

	assert.match(await putOnTv(dir, exec, person(), openUrl), /did not match its checksum/);
	assert.equal(existsSync(join(dir, '.local/tv-tools/tools/sdb')), false);

	checksum = createHash('sha256').update(zip).digest('hex');
	const first = person();
	assert.match(await putOnTv(dir, exec, first, openUrl), /^✓ Your home screen is open on Frame/);
	assert.ok(first.said.some(text => /Host PC IP/.test(text)), 'the person is told what to do on the TV');
	assert.ok(first.said.some(text => /^✓ Connected to Frame.*Tizen 8\.0/.test(text)), 'the person is told it is connected');
	assert.match(String(first.status.at(-1)), /^TV ✓/);
	assert.deepEqual(requests, ['/apis/v3/authors', '/apis/v1/distributors', '/apis/v3/distributors']);
	for (const key of ['author.key', 'distributor.key'])
		assert.equal(statSync(join(dir, '.local/samsung', key)).mode & 0o077, 0, `${key} must be private`);

	assert.match(await putOnTv(dir, exec, person(), openUrl), /^✓/);
	assert.equal(signIns, 1, 'an update must not ask for another sign-in');

	// Check the package with a separate XML reader, not the code that wrote it.
	writeFileSync(join(ca, 'verify.py'), VERIFY);
	const names = execFileSync('python3', ['verify.py', join(dir, 'dist/CleanFrame.wgt'), join(dir, '.local/samsung')], {cwd: ca}).toString();
	for (const name of ['config.xml', 'design.js', 'designs.css', 'main.js']) assert.ok(names.split('\n').includes(name), `${name} must be in the app`);
});

const VERIFY = `
import base64, hashlib, io, subprocess, sys, zipfile
import xml.etree.ElementTree as X
from pathlib import Path
from urllib.parse import unquote
NS = '{http://www.w3.org/2000/09/xmldsig#}'
wgt, keys = zipfile.ZipFile(sys.argv[1]), Path(sys.argv[2])
names = set(wgt.namelist())
def canonical(element):
    X.register_namespace('', NS[1:-1])
    X.register_namespace('dsp', 'http://www.w3.org/2009/xmldsig-properties')
    element.tail = None
    return X.canonicalize(X.tostring(element, encoding='unicode')).encode()
for file, role, left_out in [('author-signature.xml', 'author', {'author-signature.xml', 'signature1.xml'}), ('signature1.xml', 'distributor', {'signature1.xml'})]:
    root = X.fromstring(wgt.read(file))
    info = root.find(NS + 'SignedInfo')
    seen = set()
    for item in info.findall(NS + 'Reference'):
        digest = base64.b64decode(item.find(NS + 'DigestValue').text)
        if item.get('URI') == '#prop': continue
        path = unquote(item.get('URI')); seen.add(path)
        assert digest == hashlib.sha256(wgt.read(path)).digest(), path
    assert seen == names - left_out, seen ^ (names - left_out)
    Path('info.bin').write_bytes(canonical(info))
    Path('sig.bin').write_bytes(base64.b64decode(root.find(NS + 'SignatureValue').text))
    Path('pub.pem').write_bytes(subprocess.run(['openssl', 'x509', '-in', str(keys / (role + '.pem')), '-noout', '-pubkey'], capture_output=True, check=True).stdout)
    subprocess.run(['openssl', 'dgst', '-sha256', '-verify', 'pub.pem', '-signature', 'sig.bin', 'info.bin'], check=True, stdout=sys.stderr)
print('\\n'.join(sorted(names)))
`;
