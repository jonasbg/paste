const EXTENSION_MIME = {
	txt: 'text/plain',
	md: 'text/markdown',
	markdown: 'text/markdown',
	rst: 'text/prs.fallenstein.rst',
	rtf: 'application/rtf',
	json: 'application/json',
	jsonl: 'application/jsonl',
	xml: 'application/xml',
	yaml: 'text/yaml',
	yml: 'text/yaml',
	toml: 'application/toml',
	csv: 'text/csv',
	tsv: 'text/tab-separated-values',
	ini: 'text/plain',
	conf: 'text/plain',
	cfg: 'text/plain',
	env: 'text/plain',
	gradle: 'text/plain',
	properties: 'text/plain',
	lock: 'text/plain',
	sh: 'application/x-sh',
	bash: 'application/x-sh',
	zsh: 'application/x-zsh',
	fish: 'application/x-fish',
	ps1: 'application/x-powershell',
	js: 'text/javascript',
	mjs: 'text/javascript',
	ts: 'text/typescript',
	jsx: 'text/jsx',
	tsx: 'text/tsx',
	lua: 'text/x-lua',
	r: 'text/x-r',
	rmd: 'text/x-rmarkdown',
	html: 'text/html',
	htm: 'text/html',
	css: 'text/css',
	scss: 'text/x-scss',
	svelte: 'text/x-svelte',
	vue: 'text/x-vue',
	astro: 'text/x-astro',
	py: 'text/x-python',
	rb: 'text/x-ruby',
	php: 'text/x-php',
	java: 'text/x-java-source',
	go: 'text/x-go',
	rs: 'text/x-rust',
	c: 'text/x-c',
	cc: 'text/x-c++',
	cpp: 'text/x-c++',
	h: 'text/x-c',
	hpp: 'text/x-c++',
	kt: 'text/x-kotlin',
	kts: 'text/x-kotlin',
	swift: 'text/x-swift',
	dart: 'text/x-dart',
	sql: 'text/x-sql',
	scala: 'text/x-scala',
	ex: 'text/x-elixir',
	exs: 'text/x-elixir',
	hs: 'text/x-haskell',
	zig: 'text/x-zig',
	pl: 'text/x-perl',
	pm: 'text/x-perl',
	diff: 'text/x-patch',
	patch: 'text/x-patch',
	log: 'text/plain'
};

const GENERIC_MIME_TYPES = new Set(['application/octet-stream', 'text/plain']);

const TEXT_SUBTYPES = new Set([
	'json', 'xml', 'yaml', 'javascript', 'ecmascript', 'toml', 'markdown', 'rtf',
	'x-sh', 'x-shellscript', 'x-httpd-php', 'x-python', 'x-sql', 'x-perl', 'x-ruby',
	'x-java', 'x-c', 'x-c++', 'x-go', 'x-rust', 'x-lua', 'x-r', 'x-scss', 'x-svelte',
	'x-vue', 'x-astro', 'x-powershell', 'x-fish', 'x-zsh', 'x-scala', 'x-elixir',
	'x-haskell', 'x-zig', 'x-kotlin', 'x-swift', 'x-dart', 'x-patch'
]);

function getExtension(filename) {
	if (!filename) return '';
	const dotIndex = filename.lastIndexOf('.');
	if (dotIndex < 0) return '';
	return filename.slice(dotIndex + 1).toLowerCase();
}

export function isTextBased(type) {
	if (!type) return false;
	const lower = type.toLowerCase().split(';', 1)[0].trim();
	if (lower.startsWith('text/')) return true;
	const subtype = lower.includes('/') ? lower.split('/')[1] : lower;
	if (TEXT_SUBTYPES.has(subtype)) return true;
	return ['json', 'xml', 'yaml'].some((suffix) => subtype.endsWith(`+${suffix}`));
}

export function normalizeMimeType(file) {
	const browserType = file.type?.toLowerCase().split(';', 1)[0].trim() || '';
	const ext = getExtension(file.name);
	if (browserType && !GENERIC_MIME_TYPES.has(browserType)) return browserType;
	if (EXTENSION_MIME[ext]) return EXTENSION_MIME[ext];
	if (browserType) return browserType;
	return 'application/octet-stream';
}
