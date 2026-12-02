import {
	config,
	copyToClipboard,
	formatFileSize,
	formatRemainingBadge,
	t
} from './bootstrap.js';
import {
	deriveFromPassphrase,
	generateHmacToken,
	generatePassphrase,
	initWasm
} from './wasm.js';
import { downloadSaveAndAck, fetchMetadata, uploadEncryptedFile } from './transfer.js';
import { PreviewController } from './preview.js';
import { SmoothProgress } from './progress.js';
import { renderQrInto } from './qrcode.js';

// Kick off WASM loading immediately in the background.
void initWasm();

const $ = (id) => document.getElementById(id);

const els = {
	fileInput: $('file-input'),
	uploadArea: $('upload-area'),
	dropZone: $('drop-zone'),
	pasteAffordance: $('paste-affordance'),
	pasteAffordanceBtn: $('paste-affordance-btn'),
	pasteAffordanceLabel: $('paste-affordance-label'),
	fileSizeError: $('file-size-error'),
	selectedCard: $('selected-file-card'),
	selectedName: $('selected-file-name'),
	selectedSize: $('selected-file-size'),
	removeFileBtn: $('remove-file-btn'),
	limitPills: $('download-limit-pills'),
	customLimitBtn: $('custom-limit-btn'),
	customLimitInput: $('custom-limit-input'),
	uploadBtn: $('upload-btn'),
	uploadProgressCard: $('upload-progress-card'),
	uploadProgressName: $('upload-progress-name'),
	uploadProgressSize: $('upload-progress-size'),
	uploadProgressEtaDot: $('upload-progress-eta-dot'),
	uploadProgressEta: $('upload-progress-eta'),
	uploadProgressPct: $('upload-progress-pct'),
	uploadProgressFill: $('upload-progress-fill'),
	uploadSpinner: $('upload-spinner'),
	uploadCheckmark: $('upload-checkmark'),
	uploadErrorCard: $('upload-error-card'),
	uploadErrorText: $('upload-error-text'),
	uploadRetryBtn: $('upload-retry-btn'),
	sharePanel: $('share-panel'),
	shareDownloadsBadge: $('share-downloads-badge'),
	sharePassphraseLink: $('share-passphrase-link'),
	sharePassphraseCode: $('share-passphrase-code'),
	shareQr: $('share-qr'),
	shareSecureUrl: $('share-secure-url'),
	shareSecureBase: $('share-secure-base'),
	shareSecureKey: $('share-secure-key'),
	copyToast: $('copy-toast'),

	passphraseSeparator: $('passphrase-separator'),
	passphraseForm: $('passphrase-form'),
	passphraseInput: $('passphrase-input'),
	passphraseError: $('passphrase-error'),
	retrieveLoading: $('retrieve-loading'),
	retrieveUnavailable: $('retrieve-unavailable'),
	retrieveFileView: $('retrieve-file-view'),
	retrieveFileName: $('retrieve-file-name'),
	retrieveFileSize: $('retrieve-file-size'),
	retrieveRemainingBadge: $('retrieve-remaining-badge'),
	retrieveEtaDot: $('retrieve-eta-dot'),
	retrieveEta: $('retrieve-eta'),
	retrievePct: $('retrieve-pct'),
	retrieveProgressTrack: $('retrieve-progress-track'),
	retrieveProgressFill: $('retrieve-progress-fill'),
	retrieveStatusMsg: $('retrieve-status-msg'),
	retrieveDownloadBtn: $('retrieve-download-btn'),
	retrieveError: $('retrieve-error'),
	retrieveQrCard: $('retrieve-qr-card'),
	retrieveQrSvg: $('retrieve-qr-svg')
};

const preview = new PreviewController({
	card: $('retrieve-preview-card'),
	titleEl: $('retrieve-preview-title'),
	copyBtn: $('retrieve-preview-copy'),
	bodyEl: $('retrieve-preview-body'),
	truncatedEl: $('retrieve-preview-truncated')
});

const uploadAnim = new SmoothProgress((pct, eta) => {
	els.uploadProgressPct.textContent = `${Math.round(pct)}%`;
	els.uploadProgressFill.style.width = `${pct}%`;
	els.uploadProgressEta.textContent = eta;
	const showEta = Boolean(eta) && state.upload.kind === 'uploading';
	els.uploadProgressEta.hidden = !showEta;
	els.uploadProgressEtaDot.hidden = !showEta;
});

const dlAnim = new SmoothProgress((pct, eta) => {
	els.retrievePct.textContent = `${Math.round(pct)}%`;
	els.retrieveProgressFill.style.width = `${pct}%`;
	els.retrieveEta.textContent = eta;
	const showEta = Boolean(eta) && state.retrieve.kind === 'downloading';
	els.retrieveEta.hidden = !showEta;
	els.retrieveEtaDot.hidden = !showEta;
});

const state = {
	upload: { kind: 'idle' },
	retrieve: { kind: 'idle', error: null },
	maxDownloads: 1,
	uploadAttempt: 0,
	retrieveAttempt: 0,
	dragCounter: 0
};

let copyToastTimer = null;

function showCopyToast(msg) {
	els.copyToast.textContent = msg;
	els.copyToast.hidden = false;
	clearTimeout(copyToastTimer);
	copyToastTimer = setTimeout(() => {
		els.copyToast.hidden = true;
	}, 3000);
}

function render() {
	const u = state.upload;
	const r = state.retrieve;
	const hasRetrieved = r.kind === 'ready' || r.kind === 'downloading' || r.kind === 'downloaded' || r.kind === 'download-failed' || r.kind === 'unavailable';

	// Upload area
	els.uploadArea.hidden = hasRetrieved;
	els.dropZone.hidden = u.kind !== 'idle';
	els.selectedCard.hidden = u.kind !== 'selected';
	els.uploadProgressCard.hidden = u.kind !== 'uploading';
	els.uploadErrorCard.hidden = u.kind !== 'failed';
	els.sharePanel.hidden = u.kind !== 'shared';

	if (u.kind === 'selected') {
		els.selectedName.textContent = u.file.name;
		els.selectedSize.textContent = formatFileSize(u.file.size);
	}
	if (u.kind === 'uploading' || u.kind === 'shared') {
		els.uploadProgressName.textContent = u.file.name;
		els.uploadProgressSize.textContent = formatFileSize(u.file.size);
		els.uploadSpinner.hidden = u.kind === 'shared';
		els.uploadCheckmark.hidden = u.kind !== 'shared';
		els.uploadProgressFill.classList.toggle('complete', u.kind === 'shared');
	}
	if (u.kind === 'failed') {
		els.uploadErrorText.textContent = u.error;
	}
	if (u.kind === 'shared') {
		const passphraseLink = `${window.location.origin}/#passphrase=${u.passphrase}`;
		const baseUrl = `${window.location.origin}/${u.fileId}`;
		const secureUrl = `${baseUrl}#key=${u.key}`;
		els.shareDownloadsBadge.textContent =
			u.maxDownloads === 0
				? t('download.unlimited')
				: u.maxDownloads === 1
					? t('download.remainingOne')
					: t('download.remainingMany', { count: u.maxDownloads });
		els.sharePassphraseLink.value = passphraseLink;
		els.sharePassphraseCode.value = u.passphrase;
		els.shareSecureUrl.value = secureUrl;
		els.shareSecureBase.value = baseUrl;
		els.shareSecureKey.value = u.key;
		renderQrInto(els.shareQr, passphraseLink, 124, t('download.qrTitle'));
	}

	// Passphrase / retrieve area (only show the passphrase form while upload is idle)
	els.passphraseSeparator.hidden = hasRetrieved || u.kind !== 'idle';
	els.passphraseForm.hidden = hasRetrieved || u.kind !== 'idle' || r.kind === 'resolving';
	els.retrieveLoading.hidden = r.kind !== 'resolving';
	els.retrieveUnavailable.hidden = r.kind !== 'unavailable';
	if (r.kind === 'unavailable') {
		els.retrieveUnavailable.textContent = r.message;
	}
	els.passphraseError.hidden = !(r.kind === 'idle' && r.error);
	if (r.kind === 'idle' && r.error) {
		els.passphraseError.textContent = r.error;
	}

	const showFile = r.kind === 'ready' || r.kind === 'downloading' || r.kind === 'downloaded' || r.kind === 'download-failed';
	els.retrieveFileView.hidden = !showFile;

	if (showFile) {
		const f = r.file;
		els.retrieveFileName.textContent = f.metadata.filename;
		els.retrieveFileSize.textContent = f.fileSize;

		const badgeText = formatRemainingBadge(f.remainingDownloads);
		els.retrieveRemainingBadge.textContent = badgeText;
		els.retrieveRemainingBadge.hidden = !badgeText || (r.kind === 'downloaded' && r.deleted);

		const isDownloading = r.kind === 'downloading';
		const isDownloaded = r.kind === 'downloaded';
		els.retrieveProgressTrack.hidden = !isDownloading && !isDownloaded;
		els.retrievePct.hidden = !isDownloading && !isDownloaded;

		els.retrieveError.hidden = r.kind !== 'download-failed';
		if (r.kind === 'download-failed') {
			els.retrieveError.textContent = r.error;
		}

		if (isDownloaded) {
			els.retrieveStatusMsg.hidden = false;
			if (r.deleted) {
				els.retrieveStatusMsg.textContent = t('download.fileDeleted');
				els.retrieveDownloadBtn.hidden = true;
			} else if (r.remaining === 'unlimited') {
				els.retrieveStatusMsg.textContent = t('download.downloadedUnlimited');
				els.retrieveDownloadBtn.hidden = false;
				els.retrieveDownloadBtn.disabled = false;
				els.retrieveDownloadBtn.textContent = t('download.downloadAgain');
			} else if (typeof r.remaining === 'number' && r.remaining > 0) {
				els.retrieveStatusMsg.textContent =
					r.remaining === 1
						? t('download.downloadedRemainingOne')
						: t('download.downloadedRemainingMany', { count: r.remaining });
				els.retrieveDownloadBtn.hidden = false;
				els.retrieveDownloadBtn.disabled = false;
				els.retrieveDownloadBtn.textContent = t('download.downloadAgain');
			} else {
				els.retrieveStatusMsg.textContent = t('download.fileDeleted');
				els.retrieveDownloadBtn.hidden = true;
			}
		} else {
			els.retrieveStatusMsg.hidden = true;
			els.retrieveDownloadBtn.hidden = false;
			els.retrieveDownloadBtn.disabled = isDownloading;
			els.retrieveDownloadBtn.textContent = isDownloading ? t('download.downloadingAria') : t('common.download');
		}

		const showQr = !(isDownloaded && r.deleted);
		els.retrieveQrCard.hidden = !showQr;
		if (showQr) {
			const qrUrl = `${window.location.origin}/#passphrase=${f.passphrase}`;
			renderQrInto(els.retrieveQrSvg, qrUrl, 124, t('download.qrTitle'));
		}
	}
}

function acceptFile(file) {
	if (state.upload.kind === 'uploading' || state.upload.kind === 'shared') return false;
	if (file.size > config.max_file_size_bytes) {
		els.fileSizeError.textContent = t('upload.fileTooLarge', { size: config.max_file_size });
		els.fileSizeError.hidden = false;
		return false;
	}
	els.fileSizeError.hidden = true;
	state.upload = { kind: 'selected', file };
	render();
	return true;
}

// Drop zone interactions
els.dropZone.addEventListener('click', (e) => {
	if (e.target.closest('#paste-affordance')) return;
	els.fileInput.click();
});
els.dropZone.addEventListener('keydown', (e) => {
	if (e.key === 'Enter' || e.key === ' ') {
		e.preventDefault();
		els.fileInput.click();
	}
});
els.fileInput.addEventListener('change', () => {
	if (els.fileInput.files?.length) {
		if (!acceptFile(els.fileInput.files[0])) els.fileInput.value = '';
	}
});

els.dropZone.addEventListener('dragenter', (e) => {
	e.preventDefault();
	state.dragCounter++;
	els.dropZone.classList.add('dragging');
});
els.dropZone.addEventListener('dragover', (e) => e.preventDefault());
els.dropZone.addEventListener('dragleave', (e) => {
	e.preventDefault();
	state.dragCounter = Math.max(0, state.dragCounter - 1);
	if (state.dragCounter === 0) els.dropZone.classList.remove('dragging');
});
els.dropZone.addEventListener('drop', (e) => {
	e.preventDefault();
	state.dragCounter = 0;
	els.dropZone.classList.remove('dragging');
	const file = e.dataTransfer?.files?.[0];
	if (file) acceptFile(file);
});

// Global paste (Ctrl/Cmd+V)
window.addEventListener('paste', (e) => {
	if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') return;
	if (state.upload.kind !== 'idle' && state.upload.kind !== 'selected') return;
	const items = e.clipboardData?.items;
	if (!items) return;
	for (const item of items) {
		if (item.kind === 'file') {
			const file = item.getAsFile();
			if (file) {
				e.preventDefault();
				acceptFile(file);
				return;
			}
		}
	}
	const text = e.clipboardData?.getData('text/plain');
	if (text) {
		e.preventDefault();
		acceptFile(new File([text], 'pasted-text.txt', { type: 'text/plain' }));
	}
});

// Download limit pills
els.limitPills.addEventListener('click', (e) => {
	const btn = e.target.closest('.pill-btn');
	if (!btn) return;
	els.limitPills.querySelectorAll('.pill-btn').forEach((b) => b.classList.remove('active'));
	btn.classList.add('active');
	if (btn === els.customLimitBtn) {
		els.customLimitInput.hidden = false;
		els.customLimitInput.focus();
		const parsed = parseInt(els.customLimitInput.value, 10);
		state.maxDownloads = isNaN(parsed) ? 2 : Math.max(1, Math.min(config.max_downloads_limit, parsed));
	} else {
		els.customLimitInput.hidden = true;
		state.maxDownloads = parseInt(btn.dataset.limit, 10) || 0;
	}
});
els.customLimitInput.addEventListener('input', () => {
	const parsed = parseInt(els.customLimitInput.value, 10);
	if (!isNaN(parsed)) {
		state.maxDownloads = Math.max(1, Math.min(config.max_downloads_limit, parsed));
	}
});

// Remove selected file
els.removeFileBtn.addEventListener('click', () => {
	state.uploadAttempt++;
	state.upload = { kind: 'idle' };
	els.fileInput.value = '';
	render();
});

// Upload handler
async function startUpload() {
	if (state.upload.kind !== 'selected' && state.upload.kind !== 'failed') return;
	const file = state.upload.file;
	const attempt = ++state.uploadAttempt;
	const isCurrent = () => attempt === state.uploadAttempt;

	state.upload = { kind: 'uploading', file };
	uploadAnim.begin();
	render();

	try {
		const passphrase = await generatePassphrase();
		const { fileId, key } = await deriveFromPassphrase(passphrase);
		const chosenMax =
			state.maxDownloads === 0
				? 0
				: Math.max(1, Math.min(config.max_downloads_limit, Math.floor(state.maxDownloads)));

		await uploadEncryptedFile(
			file,
			key,
			(pct) => {
				if (isCurrent()) uploadAnim.set(pct);
			},
			fileId,
			chosenMax
		);

		if (!isCurrent()) return;
		uploadAnim.complete();
		state.upload = { kind: 'shared', file, passphrase, fileId, key, maxDownloads: chosenMax };
		render();
	} catch (err) {
		if (!isCurrent()) return;
		uploadAnim.reset();
		state.upload = {
			kind: 'failed',
			file,
			error: err instanceof Error ? err.message : t('service.uploadUnknownError')
		};
		render();
	}
}

els.uploadBtn.addEventListener('click', startUpload);
els.uploadRetryBtn.addEventListener('click', startUpload);

// Share copy buttons
els.sharePanel.addEventListener('click', async (e) => {
	const btn = e.target.closest('.copy-btn');
	if (!btn) return;
	const input = $(btn.dataset.copyTarget);
	if (!input) return;
	await copyToClipboard(input.value);
	showCopyToast(t('share.copiedToast', { label: t(btn.dataset.copyLabel) }));
});

// Passphrase retrieve
async function resolvePassphrase(raw) {
	const passphrase = raw.trim().toLowerCase();
	if (!passphrase) return;

	const attempt = ++state.retrieveAttempt;
	const isCurrent = () => attempt === state.retrieveAttempt;
	preview.reset();
	dlAnim.reset();
	state.retrieve = { kind: 'resolving' };
	render();

	try {
		const { fileId, key } = await deriveFromPassphrase(passphrase);
		const token = await generateHmacToken(fileId, key);
		const response = await fetchMetadata(fileId, key, token);
		if (!isCurrent()) return;

		if (window.location.hash.includes('passphrase=')) {
			window.history.replaceState(null, '', '/');
		}

		state.retrieve = {
			kind: 'ready',
			file: {
				fileId,
				key,
				passphrase,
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
				if (isCurrent() && state.retrieve.kind === 'ready') {
					state.retrieve = { kind: 'unavailable', message };
					render();
				}
			}
		});
	} catch {
		if (!isCurrent()) return;
		state.retrieve = { kind: 'idle', error: t('passphrase.invalidCode') };
		render();
	}
}

els.passphraseForm.addEventListener('submit', (e) => {
	e.preventDefault();
	void resolvePassphrase(els.passphraseInput.value);
});

els.retrieveDownloadBtn.addEventListener('click', async () => {
	const r = state.retrieve;
	if (r.kind !== 'ready' && r.kind !== 'download-failed' && !(r.kind === 'downloaded' && !r.deleted)) return;
	const file = r.file;
	const attempt = state.retrieveAttempt;

	state.retrieve = { kind: 'downloading', file };
	dlAnim.begin();
	render();

	try {
		const outcome = await downloadSaveAndAck(file.fileId, file.key, file.metadata, (pct) => dlAnim.set(pct));
		if (attempt !== state.retrieveAttempt) return;
		dlAnim.complete();
		const nextFile = { ...file, remainingDownloads: outcome.deleted ? 0 : outcome.remaining };
		state.retrieve = {
			kind: 'downloaded',
			file: nextFile,
			deleted: outcome.deleted,
			remaining: outcome.deleted ? 0 : outcome.remaining
		};
		render();
	} catch (err) {
		if (attempt !== state.retrieveAttempt) return;
		dlAnim.reset();
		state.retrieve = {
			kind: 'download-failed',
			file,
			error: err instanceof Error ? err.message : t('dl.decryptError')
		};
		render();
	}
});

// Check URL hash for #passphrase=...
const hashParams = new URLSearchParams(window.location.hash.slice(1));
const initialPassphrase = hashParams.get('passphrase');
if (initialPassphrase) {
	els.passphraseInput.value = initialPassphrase;
	void resolvePassphrase(initialPassphrase);
}

render();
