export type Exec = (call: {
	command: string;
	args?: string[];
	cwd?: string;
	signal?: AbortSignal;
}) => Promise<{stdout: string; stderr: string; code: number | null}>;

export type Ui = {
	select(question: {title: string; options: {label: string; description: string}[]}): Promise<string | undefined>;
	input(question: {title: string; placeholder?: string}): Promise<string | undefined>;
	notify(message: string): void;
	setStatus(text: string | null): unknown;
};

export type Tv = {
	host: string;
	localIp: string;
	name: string;
	isAndroid?: boolean;
	isDeveloperOn: boolean;
	allowedIp?: string;
};

// TV names come from the network, so keep only plain text.
export const plain = (value: unknown): string =>
	String(value ?? '')
		.replace(/[^\p{L}\p{N} .,_()[\]'-]/gu, '')
		.trim()
		.slice(0, 60);

export async function download(url: string, init?: RequestInit): Promise<Response> {
	const response = await fetch(url, {signal: AbortSignal.timeout(120_000), ...init});
	if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
	return response;
}
