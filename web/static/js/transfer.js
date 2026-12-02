import { config, formatFileSize, t } from './bootstrap.js';
import { initWasm, generateHmacToken } from './wasm.js';
import { normalizeMimeType } from './mime.js';

function parseDownloadHeaders(headers) {
	const rawMax = headers.get('X-Max-Downloads');
	const rawRem = headers.get('X-Downloads-Remaining');
	const maxDownloads = rawMax !== null && rawMax !== '' ? parseInt(rawMax, 10) : null;
	let remainingDownloads = null;
	if (rawRem === 'unlimited') {
		remainingDownloads = 'unlimited';
	} else if (rawRem !== null && rawRem !== '') {
		const n = parseInt(rawRem, 10);
		if (!isNaN(n)) remainingDownloads = n;
	}
	return {
		maxDownloads: maxDownloads !== null && !isNaN(maxDownloads) ? maxDownloads : null,
		remainingDownloads
	};
}

export async function fetchMetadata(fileId, key, token) {
	const wasm = await initWasm();
	const response = await fetch(`/api/metadata/${encodeURIComponent(fileId)}`, {
		headers: { 'X-HMAC-Token': token }
	});

	if (response.status === 404) throw new Error(t('service.fileNotFound'));
	if (!response.ok) throw new Error(t('service.metadataFetchError'));

	const fileSize = response.headers.get('X-File-Size');
	const { maxDownloads, remainingDownloads } = parseDownloadHeaders(response.headers);
	const encryptedData = await response.arrayBuffer();
	const metadata = wasm.decryptMetadata(key, new Uint8Array(encryptedData));
	if (metadata instanceof Error) throw metadata;
	if (!metadata?.filename) throw new Error('Invalid metadata received');

	return {
		metadata,
		size: formatFileSize(fileSize ? parseInt(fileSize, 10) : metadata.size),
		maxDownloads,
		remainingDownloads
	};
}

export async function uploadEncryptedFile(file, key, onProgress, customFileId, maxDownloads = 1) {
	if (file.size > config.max_file_size_bytes) {
		throw new Error(t('upload.fileTooLarge', { size: config.max_file_size }));
	}

	const wasm = await initWasm();
	const chunkSize = (config.chunk_size || 4) * 1024 * 1024;

	return new Promise((resolve, reject) => {
		const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
		const ws = new WebSocket(`${protocol}//${window.location.host}/api/ws/upload`);
		ws.binaryType = 'arraybuffer';

		let fileOffset = 0;
		let currentFileId = null;
		let cachedToken = null;
		let cipherId = null;
		let settled = false;

		let prefetchForOffset = -1;
		let prefetchPromise = null;
		let lastChunkDuration = 0;
		let chunkSendTime = 0;
		let chunkStartBytes = 0;
		let chunkByteSize = 0;
		let progressTimer = null;

		const stopProgressTimer = () => {
			if (progressTimer !== null) {
				clearInterval(progressTimer);
				progressTimer = null;
			}
		};

		const cleanup = () => {
			stopProgressTimer();
			if (cipherId !== null) {
				wasm.disposeCipher?.(cipherId);
				cipherId = null;
			}
		};

		const settle = (fn) => {
			if (settled) return;
			settled = true;
			cleanup();
			fn();
		};

		const msgQueue = [];
		let queueRunning = false;

		async function drainQueue() {
			if (queueRunning) return;
			queueRunning = true;
			while (msgQueue.length > 0) {
				const msg = msgQueue.shift();
				await handleMessage(msg);
			}
			queueRunning = false;
		}

		ws.onmessage = (event) => {
			if (typeof event.data !== 'string') return;
			try {
				msgQueue.push(JSON.parse(event.data));
			} catch {
				settle(() => reject(new Error('Invalid server message')));
				ws.close();
				return;
			}
			void drainQueue();
		};

		ws.onopen = () => {
			const initMsg = { type: 'init', size: file.size, maxDownloads };
			if (customFileId) initMsg.fileId = customFileId;
			ws.send(JSON.stringify(initMsg));
		};

		ws.onerror = () => settle(() => reject(new Error(t('service.uploadNetworkError'))));

		ws.onclose = (event) => {
			settle(() => {
				reject(new Error(event.wasClean ? t('service.connectionClosed') : t('service.connectionAborted')));
			});
		};

		async function prefetchNextChunk(forOffset) {
			if (cipherId === null || forOffset >= file.size) return null;
			try {
				const slice = await file.slice(forOffset, forOffset + chunkSize).arrayBuffer();
				if (cipherId === null) return null;
				const isLast = forOffset + chunkSize >= file.size;
				const encrypted = wasm.encryptChunk(cipherId, new Uint8Array(slice), isLast);
				if (!encrypted || encrypted instanceof Error) return null;
				return { encrypted, plaintextSize: slice.byteLength };
			} catch {
				return null;
			}
		}

		async function sendNextChunk() {
			if (cipherId === null) {
				settle(() => reject(new Error('Cipher not initialized')));
				ws.close();
				return;
			}

			if (fileOffset < file.size) {
				let encryptedChunk;
				let plaintextSize;

				if (prefetchPromise !== null && prefetchForOffset === fileOffset) {
					const result = await prefetchPromise;
					prefetchPromise = null;
					if (result !== null) {
						encryptedChunk = result.encrypted;
						plaintextSize = result.plaintextSize;
					}
				}

				if (!encryptedChunk) {
					const slice = await file.slice(fileOffset, fileOffset + chunkSize).arrayBuffer();
					const isLast = fileOffset + chunkSize >= file.size;
					encryptedChunk = wasm.encryptChunk(cipherId, new Uint8Array(slice), isLast);
					if (!encryptedChunk || encryptedChunk instanceof Error) {
						settle(() => reject(encryptedChunk instanceof Error ? encryptedChunk : new Error('Encryption failed')));
						ws.close();
						return;
					}
					plaintextSize = slice.byteLength;
				}

				chunkSendTime = Date.now();
				chunkStartBytes = fileOffset;
				chunkByteSize = plaintextSize;
				fileOffset += plaintextSize;

				const isLastChunk = fileOffset >= file.size;
				ws.send(encryptedChunk);

				if (!isLastChunk) {
					prefetchForOffset = fileOffset;
					prefetchPromise = prefetchNextChunk(fileOffset);
				}

				if (!isLastChunk && lastChunkDuration > 0 && file.size > 0) {
					progressTimer = setInterval(() => {
						const elapsed = Date.now() - chunkSendTime;
						const fraction = Math.min(elapsed / lastChunkDuration, 0.95);
						const estimatedBytes = chunkStartBytes + chunkByteSize * fraction;
						const pct = Math.min(Math.round((estimatedBytes / file.size) * 100), 99);
						onProgress(pct, t('service.uploading'));
					}, 100);
				}
			} else {
				ws.send(new Uint8Array([0]));
			}
		}

		async function handleMessage(response) {
			const msgType = response.type;

			if (msgType === 'error' || response.error) {
				settle(() =>
					reject(new Error(typeof response.error === 'string' ? response.error : t('service.uploadUnknownError')))
				);
				ws.close();
				return;
			}

			if (msgType === 'id' && !currentFileId) {
				currentFileId = response.id;
				cachedToken = await generateHmacToken(currentFileId, key);
				ws.send(JSON.stringify({ type: 'token', token: cachedToken }));
				return;
			}

			if (msgType === 'token_accepted') {
				const metadata = {
					filename: file.name,
					contentType: normalizeMimeType(file),
					size: file.size
				};
				const metadataBytes = new TextEncoder().encode(JSON.stringify(metadata));
				const encryptedMetadata = wasm.encrypt(key, metadataBytes);
				if (encryptedMetadata instanceof Error) {
					settle(() => reject(encryptedMetadata));
					ws.close();
					return;
				}
				const header = new Uint8Array(16 + encryptedMetadata.length - 12);
				header.set(encryptedMetadata.slice(0, 12), 0);
				new DataView(header.buffer).setUint32(12, encryptedMetadata.length - 12, true);
				header.set(encryptedMetadata.slice(12), 16);
				ws.send(header);
				return;
			}

			if (msgType === 'ready') {
				const streamResult = wasm.createEncryptionStream(key);
				if (!streamResult || typeof streamResult.id !== 'number' || !streamResult.iv) {
					settle(() => reject(new Error('Failed to initialize encryption stream')));
					ws.close();
					return;
				}
				cipherId = streamResult.id;
				ws.send(streamResult.iv);
				await sendNextChunk();
				return;
			}

			if (msgType === 'ack') {
				stopProgressTimer();
				if (chunkSendTime > 0) lastChunkDuration = Date.now() - chunkSendTime;
				const pct = file.size > 0 ? Math.min(Math.round((fileOffset / file.size) * 100), 99) : 99;
				onProgress(pct, t('service.uploading'));
				await sendNextChunk();
				return;
			}

			if (msgType === 'complete' && currentFileId) {
				onProgress(100, t('service.done'));
				settle(() => resolve({ fileId: currentFileId, token: cachedToken }));
				ws.close();
			}
		}
	});
}

async function fetchAndDecryptBuffer(fileId, key, token, onProgress, opts = {}) {
	const wasm = await initWasm();
	const chunkSize = (config.chunk_size || 4) * 1024 * 1024 + 16;

	const headers = { 'X-HMAC-Token': token };
	if (opts.purpose) headers['X-Paste-Purpose'] = opts.purpose;
	if (opts.ackMode) headers['X-Paste-Ack'] = '1';
	if (opts.lease) headers['X-Download-Lease'] = opts.lease;

	const response = await fetch(`/api/download/${encodeURIComponent(fileId)}`, { headers });
	if (!response.ok) {
		if (response.status === 403) throw new Error('Invalid access token');
		throw new Error('Failed to download file');
	}

	const lease = response.headers.get('X-Download-Lease') || opts.lease || '';
	const { maxDownloads, remainingDownloads } = parseDownloadHeaders(response.headers);
	const contentLength = +(response.headers.get('Content-Length') || 0);
	const reader = response.body.getReader();

	const decryptedChunks = [];
	let receivedLength = 0;
	let headerProcessed = false;
	let decryptionInitialized = false;
	let cipherId = null;
	let bufferedData = new Uint8Array(0);
	let lastReport = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			receivedLength += value.length;
			if (contentLength > 0 && onProgress) {
				const now = Date.now();
				if (now - lastReport > 80) {
					lastReport = now;
					onProgress(Math.min(Math.round((receivedLength / contentLength) * 100), 99));
				}
			}

			const merged = new Uint8Array(bufferedData.length + value.length);
			merged.set(bufferedData);
			merged.set(value, bufferedData.length);
			bufferedData = merged;

			if (!headerProcessed) {
				if (bufferedData.length < 16) continue;
				const metadataLen = new DataView(bufferedData.buffer).getUint32(12, true);
				const headerLen = 16 + metadataLen;
				if (bufferedData.length < headerLen) continue;
				headerProcessed = true;
				bufferedData = bufferedData.slice(headerLen);
			}

			if (!decryptionInitialized && bufferedData.length >= 12) {
				const iv = bufferedData.slice(0, 12);
				cipherId = wasm.createDecryptionStream(key, iv);
				if (typeof cipherId !== 'number') {
					cipherId = null;
					throw new Error('Failed to initialize decryption stream');
				}
				decryptionInitialized = true;
				bufferedData = bufferedData.slice(12);
			}

			if (decryptionInitialized && bufferedData.length > chunkSize && cipherId !== null) {
				while (bufferedData.length > chunkSize) {
					const chunk = bufferedData.slice(0, chunkSize);
					const decrypted = wasm.decryptChunk(cipherId, chunk, false);
					if (!decrypted || decrypted instanceof Error) {
						throw new Error('Failed to decrypt chunk');
					}
					decryptedChunks.push(new Uint8Array(decrypted));
					bufferedData = bufferedData.slice(chunkSize);
				}
			}
		}

		if (bufferedData.length > 0 && decryptionInitialized && cipherId !== null) {
			const decrypted = wasm.decryptChunk(cipherId, bufferedData, true);
			if (!decrypted || decrypted instanceof Error) {
				throw new Error('Failed to decrypt final chunk');
			}
			decryptedChunks.push(new Uint8Array(decrypted));
		}

		if (contentLength > 0 && receivedLength < contentLength) {
			const err = new Error('Download stream truncated');
			err.retryable = true;
			err.lease = lease;
			throw err;
		}
	} catch (err) {
		if (lease && !err.lease) err.lease = lease;
		throw err;
	} finally {
		if (typeof cipherId === 'number') wasm.disposeCipher?.(cipherId);
	}

	return { decryptedChunks, lease, maxDownloads, remainingDownloads };
}

export async function downloadPreviewBlob(fileId, key, token, metadata) {
	const { decryptedChunks } = await fetchAndDecryptBuffer(fileId, key, token, null, {
		purpose: 'preview'
	});
	return new Blob(decryptedChunks, {
		type: metadata?.contentType || 'application/octet-stream'
	});
}

/**
 * Download, decrypt, save to disk, and explicitly acknowledge receipt via
 * POST /api/download/:id/ack so files behind buffering reverse proxies are only
 * deleted once the browser has received and verified the entire encrypted file.
 */
export async function downloadSaveAndAck(fileId, key, metadata, onProgress) {
	const token = await generateHmacToken(fileId, key);
	onProgress?.(0);

	let result;
	try {
		result = await fetchAndDecryptBuffer(fileId, key, token, onProgress, { ackMode: true });
	} catch (err) {
		// If we already hold a lease and the stream dropped mid-transfer (e.g. behind
		// Cloudflare/Traefik), retry once under the same lease without consuming a slot.
		if (err?.lease && (err.retryable || err.name === 'TypeError')) {
			onProgress?.(0);
			result = await fetchAndDecryptBuffer(fileId, key, token, onProgress, {
				ackMode: true,
				lease: err.lease
			});
		} else {
			throw err;
		}
	}

	const totalBytes = result.decryptedChunks.reduce((sum, c) => sum + c.byteLength, 0);
	if (totalBytes === 0 && (metadata?.size ?? 0) > 0) {
		throw new Error(t('dl.decryptError'));
	}

	const blob = new Blob(result.decryptedChunks, {
		type: metadata?.contentType || 'application/octet-stream'
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = metadata?.filename || 'download';
	document.body.appendChild(a);
	a.click();
	document.body.removeChild(a);
	setTimeout(() => URL.revokeObjectURL(url), 1000);
	onProgress?.(100);

	// Acknowledge full receipt & decryption with the server.
	if (result.lease) {
		try {
			const ackResp = await fetch(`/api/download/${encodeURIComponent(fileId)}/ack`, {
				method: 'POST',
				headers: {
					'X-HMAC-Token': token,
					'X-Download-Lease': result.lease
				}
			});
			if (ackResp.ok) {
				const ack = await ackResp.json();
				if (ack.deleted) return { deleted: true };
				if (ack.remaining !== undefined) {
					return {
						deleted: false,
						remaining: ack.remaining,
						maxDownloads: ack.max_downloads ?? result.maxDownloads
					};
				}
			}
		} catch (ackErr) {
			console.warn('Download ack failed (server grace timer will finalize):', ackErr);
		}
	}

	if (result.remainingDownloads === 0) return { deleted: true };
	return {
		deleted: false,
		remaining: result.remainingDownloads ?? 0,
		maxDownloads: result.maxDownloads
	};
}
