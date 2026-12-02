import { fileId, formatRemainingBadge, t } from './bootstrap.js';
import { generateHmacToken, initWasm } from './wasm.js';
import { downloadSaveAndAck, fetchMetadata } from './transfer.js';
import { PreviewController } from './preview.js';
import { SmoothProgress } from './progress.js';
import { renderQrInto } from './qrcode.js';

const $ = (id) => document.getElementById(id);

const els = {
	loading: $('dl-loading'),
	keyForm: $('dl-key-form'),
	keyInput: $('dl-key-input'),
	keyError: $('dl-key-error'),
	unavailable: $('dl-unavailable'),
	fileView: $('dl-file-view'),
	fileName: $('dl-file-name'),
	fileSize: $('dl-file-size'),
	remainingBadge: $('dl-remaining-badge'),
	etaDot: $('dl-eta-dot'),
	eta: $('dl-eta'),
	pct: $('dl-pct'),
	progressTrack: $('dl-progress-track'),
	progressFill: $('dl-progress-fill'),
	statusMsg: $('dl-status-msg'),
	downloadBtn: $('dl-download-btn'),
	errorBanner: $('dl-error'),
	qrCard: $('dl-qr-card'),
	qrSvg: $('dl-qr-svg')
};

const preview = new PreviewController({
	card: $('dl-preview-card'),
	titleEl: $('dl-preview-title'),
	copyBtn: $('dl-preview-copy'),
	bodyEl: $('dl-preview-body'),
	truncatedEl: $('dl-preview-truncated')
});

const progress = new SmoothProgress((pct, eta) => {
	els.pct.textContent = `${Math.round(pct)}%`;
	els.progressFill.style.width = `${pct}%`;
	els.eta.textContent = eta;
	const showEta = Boolean(eta) && phase.kind === 'downloading';
	els.eta.hidden = !showEta;
	els.etaDot.hidden = !showEta;
});

let phase = { kind: 'loading' };

function render() {
	els.loading.hidden = phase.kind !== 'loading';
	els.keyForm.hidden = phase.kind !== 'needs-key';
	els.unavailable.hidden = phase.kind !== 'unavailable';

	if (phase.kind === 'needs-key') {
		els.keyError.hidden = !phase.error;
		els.keyError.textContent = phase.error || '';
	}
	if (phase.kind === 'unavailable') {
		els.unavailable.textContent = phase.message;
	}

	const showFile =
		phase.kind === 'ready' ||
		phase.kind === 'downloading' ||
		phase.kind === 'downloaded' ||
		phase.kind === 'download-failed';
	els.fileView.hidden = !showFile;

	if (showFile) {
		const f = phase.file;
		els.fileName.textContent = f.metadata.filename;
		els.fileSize.textContent = f.fileSize;

		const badgeText = formatRemainingBadge(f.remainingDownloads);
		els.remainingBadge.textContent = badgeText;
		els.remainingBadge.hidden = !badgeText || (phase.kind === 'downloaded' && phase.deleted);

		const isDownloading = phase.kind === 'downloading';
		const isDownloaded = phase.kind === 'downloaded';
		els.progressTrack.hidden = !isDownloading && !isDownloaded;
		els.pct.hidden = !isDownloading && !isDownloaded;

		els.errorBanner.hidden = phase.kind !== 'download-failed';
		if (phase.kind === 'download-failed') {
			els.errorBanner.textContent = phase.error;
		}

		if (isDownloaded) {
			els.statusMsg.hidden = false;
			if (phase.deleted) {
				els.statusMsg.textContent = t('download.fileDeleted');
				els.downloadBtn.hidden = true;
			} else if (phase.remaining === 'unlimited') {
				els.statusMsg.textContent = t('download.downloadedUnlimited');
				els.downloadBtn.hidden = false;
				els.downloadBtn.disabled = false;
				els.downloadBtn.textContent = t('download.downloadAgain');
			} else if (typeof phase.remaining === 'number' && phase.remaining > 0) {
				els.statusMsg.textContent =
					phase.remaining === 1
						? t('download.downloadedRemainingOne')
						: t('download.downloadedRemainingMany', { count: phase.remaining });
				els.downloadBtn.hidden = false;
				els.downloadBtn.disabled = false;
				els.downloadBtn.textContent = t('download.downloadAgain');
			} else {
				els.statusMsg.textContent = t('download.fileDeleted');
				els.downloadBtn.hidden = true;
			}
		} else {
			els.statusMsg.hidden = true;
			els.downloadBtn.hidden = false;
			els.downloadBtn.disabled = isDownloading;
			els.downloadBtn.textContent = isDownloading ? t('download.downloadingAria') : t('common.download');
		}

		const showQr = !(isDownloaded && phase.deleted);
		els.qrCard.hidden = !showQr;
		if (showQr) {
			const qrUrl = `${window.location.origin}/${fileId}#key=${phase.key}`;
			renderQrInto(els.qrSvg, qrUrl, 124, t('download.qrTitle'));
		}
	}
}

function extractKey(input) {
	const trimmed = input.trim();
	if (trimmed.includes('://')) {
		try {
			const u = new URL(trimmed);
			return new URLSearchParams(u.hash.slice(1)).get('key');
		} catch {
			return null;
		}
	}
	return /^[A-Za-z0-9+/=_-]+$/.test(trimmed) ? trimmed : null;
}

async function resolveKey(key) {
	preview.reset();
	window.history.replaceState(null, '', window.location.pathname);
	phase = { kind: 'loading' };
	render();

	try {
		await initWasm();
		const token = await generateHmacToken(fileId, key);
		const response = await fetchMetadata(fileId, key, token);
		phase = {
			kind: 'ready',
			key,
			file: {
				metadata: response.metadata,
				fileSize: response.size,
				maxDownloads: response.maxDownloads,
				remainingDownloads: response.remainingDownloads
			}
		};
		render();

		void preview.load({
			fileId,
			key,
			token,
			metadata: response.metadata,
			onUnavailable: (message) => {
				if (phase.kind === 'ready' && phase.key === key) {
					phase = { kind: 'unavailable', message };
					render();
				}
			}
		});
	} catch {
		els.keyInput.value = '';
		phase = { kind: 'needs-key', error: t('dl.metadataError') };
		render();
	}
}

els.keyForm.addEventListener('submit', (e) => {
	e.preventDefault();
	const key = extractKey(els.keyInput.value);
	if (!key) {
		phase = { kind: 'needs-key', error: t('key.invalid') };
		render();
		return;
	}
	void resolveKey(key);
});

els.downloadBtn.addEventListener('click', async () => {
	if (
		phase.kind !== 'ready' &&
		phase.kind !== 'download-failed' &&
		!(phase.kind === 'downloaded' && !phase.deleted)
	) {
		return;
	}
	const { key, file } = phase;
	phase = { kind: 'downloading', key, file };
	progress.begin();
	render();

	try {
		const outcome = await downloadSaveAndAck(fileId, key, file.metadata, (pct) => progress.set(pct));
		progress.complete();
		const nextFile = { ...file, remainingDownloads: outcome.deleted ? 0 : outcome.remaining };
		phase = {
			kind: 'downloaded',
			key,
			file: nextFile,
			deleted: outcome.deleted,
			remaining: outcome.deleted ? 0 : outcome.remaining
		};
		if (outcome.deleted) {
			window.history.replaceState({}, '', '/');
		}
		render();
	} catch (err) {
		progress.reset();
		phase = {
			kind: 'download-failed',
			key,
			file,
			error: err instanceof Error ? err.message : t('dl.decryptError')
		};
		render();
	}
});

// Boot: check URL hash for #key=...
(async () => {
	const hashKey = new URLSearchParams(window.location.hash.slice(1)).get('key');
	if (hashKey) {
		await resolveKey(hashKey);
	} else {
		void initWasm();
		phase = { kind: 'needs-key', error: null };
		render();
	}
})();
