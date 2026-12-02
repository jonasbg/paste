const raw = document.getElementById('app-bootstrap')?.textContent || '{}';
const data = JSON.parse(raw);

export const config = data.config || {
	max_file_size: '100MB',
	max_file_size_bytes: 100 * 1024 * 1024,
	id_size: 128,
	key_size: 256,
	chunk_size: 4,
	passphrase_words: 4,
	max_downloads_limit: 100
};

export const locale = data.locale || 'en';
export const fileId = data.fileId || '';
const messages = data.messages || {};

export function t(key, vars = {}) {
	let str = messages[key] ?? key;
	for (const [k, v] of Object.entries(vars)) {
		str = str.replaceAll(`{${k}}`, String(v));
	}
	return str;
}

export function formatFileSize(bytes) {
	if (!bytes && bytes !== 0) return '';
	if (bytes === 0) return '0 B';
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let size = bytes;
	let unitIndex = 0;
	while (size >= 1024 && unitIndex < units.length - 1) {
		size /= 1024;
		unitIndex++;
	}
	return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function formatEta(seconds) {
	if (!isFinite(seconds) || seconds <= 0 || seconds > 3600) return '';
	if (seconds < 60) return `${Math.ceil(seconds)}s ${t('common.remaining')}`;
	const mins = Math.floor(seconds / 60);
	const secs = Math.ceil(seconds % 60);
	return `${mins}m${secs > 0 ? ` ${secs}s` : ''} ${t('common.remaining')}`;
}

export function formatRemainingBadge(rem) {
	if (rem === 'unlimited') return t('download.unlimited');
	if (typeof rem === 'number') {
		if (rem <= 0) return '';
		return rem === 1
			? t('download.remainingOne')
			: t('download.remainingMany', { count: rem });
	}
	return '';
}

export async function copyToClipboard(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		const el = document.createElement('textarea');
		el.value = text;
		el.setAttribute('readonly', '');
		el.style.position = 'fixed';
		el.style.opacity = '0';
		document.body.appendChild(el);
		el.select();
		const ok = document.execCommand('copy');
		document.body.removeChild(el);
		return ok;
	}
}
