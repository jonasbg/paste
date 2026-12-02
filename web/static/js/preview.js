import { copyToClipboard, t } from './bootstrap.js';
import { isTextBased } from './mime.js';
import { downloadPreviewBlob } from './transfer.js';

export const TEXT_PREVIEW_MAX_BYTES = 1024 * 1024;
export const TEXT_PREVIEW_MAX_CHARS = 120_000;
export const IMAGE_PREVIEW_MAX_BYTES = 10 * 1024 * 1024;

const TEXT_PREVIEW_EXTENSIONS = new Set([
	'txt', 'md', 'markdown', 'json', 'jsonl', 'log', 'csv', 'tsv', 'xml', 'yaml', 'yml',
	'toml', 'ini', 'conf', 'cfg', 'env', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'js', 'ts',
	'jsx', 'tsx', 'css', 'scss', 'html', 'htm', 'svelte', 'py', 'rb', 'php', 'java', 'go',
	'rs', 'c', 'cc', 'cpp', 'h', 'hpp', 'sql', 'kt', 'kts', 'swift', 'dart', 'lua', 'r',
	'rmd', 'vue', 'astro', 'scala', 'ex', 'exs', 'hs', 'zig', 'diff', 'patch', 'lock',
	'gradle', 'pl', 'pm', 'properties', 'rtf'
]);

const IMAGE_PREVIEW_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif', 'svg']);

const CODE_EXTENSIONS = new Set([
	'js', 'ts', 'jsx', 'tsx', 'css', 'scss', 'html', 'htm', 'svelte', 'py', 'rb', 'php',
	'java', 'go', 'rs', 'c', 'cc', 'cpp', 'h', 'hpp', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'sql'
]);

function getExt(filename) {
	if (!filename || !filename.includes('.')) return '';
	return filename.split('.').pop().toLowerCase();
}

export function isTextPreviewable(meta) {
	if (!meta?.filename) return false;
	const ct = meta.contentType?.toLowerCase() || '';
	if (ct && isTextBased(ct)) return true;
	return TEXT_PREVIEW_EXTENSIONS.has(getExt(meta.filename));
}

export function isImagePreviewable(meta) {
	if (!meta?.filename) return false;
	const ct = meta.contentType?.toLowerCase() || '';
	if (ct.startsWith('image/')) return true;
	return IMAGE_PREVIEW_EXTENSIONS.has(getExt(meta.filename));
}

function escapeHtml(str) {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function formatLimit(bytes) {
	if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
	if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${bytes} B`;
}

function tokenizeSource(source, pattern, classify) {
	let lastIndex = 0;
	let html = '';
	source.replace(pattern, (match, ...args) => {
		const offset = args[args.length - 2];
		const cls = classify(match, offset, source);
		html += escapeHtml(source.slice(lastIndex, offset));
		html += cls ? `<span class="${cls}">${escapeHtml(match)}</span>` : escapeHtml(match);
		lastIndex = offset + match.length;
		return match;
	});
	html += escapeHtml(source.slice(lastIndex));
	return html;
}

function renderTextHtml(source, meta) {
	const ext = getExt(meta.filename);
	const ct = meta.contentType?.toLowerCase() || '';

	if (ext === 'csv' || ct.includes('csv') || ext === 'tsv' || ct.includes('tab-separated-values')) {
		const delim = ext === 'tsv' || ct.includes('tab-separated-values') ? '\t' : ',';
		const lines = source.split('\n').filter((l) => l.length > 0).slice(0, 50);
		if (lines.length > 0) {
			const rows = lines.map((line) => line.split(delim).slice(0, 20));
			const head = rows[0].map((c) => `<th>${escapeHtml(c)}</th>`).join('');
			const body = rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
			return `<table class="preview-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
		}
	}

	if (ext === 'json' || ext === 'jsonl' || ct.includes('json')) {
		let normalized = source;
		try { normalized = JSON.stringify(JSON.parse(source), null, 2); } catch {}
		const html = tokenizeSource(
			normalized,
			/"(?:\\.|[^"\\])*"|\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:]/g,
			(tok, off, inp) => {
				if (tok.startsWith('"')) return /^\s*:/.test(inp.slice(off + tok.length)) ? 'tok-key' : 'tok-string';
				if (tok === 'true' || tok === 'false') return 'tok-bool';
				if (tok === 'null') return 'tok-null';
				if (/^-?\d/.test(tok)) return 'tok-number';
				return 'tok-punct';
			}
		);
		return `<pre class="preview-pre"><code>${html}</code></pre>`;
	}

	if (CODE_EXTENSIONS.has(ext) || ct.includes('javascript')) {
		const html = tokenizeSource(
			source,
			/(\/\/.*$|#.*$|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`])*`|\b(function|return|const|let|var|if|else|for|while|class|import|export|from|async|await|try|catch|switch|case|break|continue|new|package|func|struct|interface|type|SELECT|FROM|WHERE)\b|\btrue\b|\bfalse\b|\bnull\b|\bundefined\b|-?\b\d+(?:\.\d+)?\b)/gm,
			(tok) => {
				if (tok.startsWith('//') || tok.startsWith('#') || tok.startsWith('/*')) return 'tok-comment';
				if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) return 'tok-string';
				if (tok === 'true' || tok === 'false') return 'tok-bool';
				if (tok === 'null' || tok === 'undefined') return 'tok-null';
				if (/^-?\d/.test(tok)) return 'tok-number';
				return 'tok-keyword';
			}
		);
		return `<pre class="preview-pre"><code>${html}</code></pre>`;
	}

	return `<pre class="preview-pre"><code>${escapeHtml(source)}</code></pre>`;
}

export class PreviewController {
	constructor({ card, titleEl, copyBtn, bodyEl, truncatedEl }) {
		this.card = card;
		this.titleEl = titleEl;
		this.copyBtn = copyBtn;
		this.bodyEl = bodyEl;
		this.truncatedEl = truncatedEl;
		this.objectUrl = null;
		this.rawText = '';
		this.runId = 0;

		this.copyBtn?.addEventListener('click', async () => {
			if (!this.rawText) return;
			await copyToClipboard(this.rawText);
			const prev = this.copyBtn.textContent;
			this.copyBtn.textContent = t('common.copied');
			setTimeout(() => { this.copyBtn.textContent = prev; }, 2000);
		});
	}

	reset() {
		this.runId++;
		if (this.objectUrl) {
			URL.revokeObjectURL(this.objectUrl);
			this.objectUrl = null;
		}
		this.rawText = '';
		this.card.hidden = true;
		this.copyBtn.hidden = true;
		this.truncatedEl.hidden = true;
		this.bodyEl.textContent = '';
	}

	async load({ fileId, key, token, metadata, onUnavailable }) {
		this.reset();
		const id = this.runId;
		const isImg = isImagePreviewable(metadata);
		const isTxt = !isImg && isTextPreviewable(metadata);
		if (!isImg && !isTxt) return;

		this.card.hidden = false;
		this.titleEl.textContent = `${t('preview.title')} · ${isImg ? t('preview.image') : t('preview.text')}`;

		const maxBytes = isImg ? IMAGE_PREVIEW_MAX_BYTES : TEXT_PREVIEW_MAX_BYTES;
		if ((metadata.size ?? 0) > maxBytes) {
			this.bodyEl.textContent = t(isImg ? 'preview.imageOnlyLimit' : 'preview.textOnlyLimit', {
				limit: formatLimit(maxBytes)
			});
			return;
		}

		this.bodyEl.textContent = t(isImg ? 'preview.loadingImage' : 'preview.loadingText');

		try {
			const blob = await downloadPreviewBlob(fileId, key, token, metadata);
			if (id !== this.runId) return;

			if (isImg) {
				this.objectUrl = URL.createObjectURL(blob);
				const img = document.createElement('img');
				img.src = this.objectUrl;
				img.alt = t('preview.imageAlt', { filename: metadata.filename || '' });
				img.className = 'preview-image';
				this.bodyEl.textContent = '';
				this.bodyEl.appendChild(img);
			} else {
				const fullText = await blob.text();
				if (id !== this.runId) return;
				if (!fullText.length) {
					this.bodyEl.textContent = t('preview.emptyTextFile');
					return;
				}
				const truncated = fullText.length > TEXT_PREVIEW_MAX_CHARS;
				const shown = truncated ? fullText.slice(0, TEXT_PREVIEW_MAX_CHARS) : fullText;
				this.rawText = shown;
				this.copyBtn.hidden = false;
				this.truncatedEl.hidden = !truncated;
				this.bodyEl.innerHTML = renderTextHtml(shown, metadata);
			}
		} catch (err) {
			if (id !== this.runId) return;
			const msg = err instanceof Error ? err.message : String(err);
			if (msg.includes('Failed to download file') || msg.includes('Invalid access token')) {
				this.reset();
				onUnavailable?.(t('dl.unavailable'));
				return;
			}
			this.bodyEl.textContent = t(isImg ? 'preview.imageLoadError' : 'preview.textLoadError');
		}
	}
}
