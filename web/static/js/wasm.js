import { config } from './bootstrap.js';

const WASM_CACHE_NAME = 'paste-wasm-cache-v3';
const WASM_PATH = '/encryption.wasm';
const WASM_VERSION_KEY = 'wasm-version';
const CURRENT_WASM_VERSION = '2.1.0-v2-format-go1.27-passphrase';
const WASM_URL = `${WASM_PATH}?v=${CURRENT_WASM_VERSION}`;

let wasmInstance = null;
let wasmInitPromise = null;

function loadWasmExecutor() {
	if (window.Go) return Promise.resolve(window.Go);

	return new Promise((resolve, reject) => {
		const script = document.createElement('script');
		script.src = `/wasm_exec.js?v=${CURRENT_WASM_VERSION}`;
		script.type = 'application/javascript';
		script.setAttribute('crossorigin', 'anonymous');
		script.onload = () => (window.Go ? resolve(window.Go) : reject(new Error('Go not defined')));
		script.onerror = () => reject(new Error('Failed to load wasm_exec.js'));
		document.head.appendChild(script);
	});
}

async function getCachedWasm() {
	if (!('caches' in window)) return null;
	try {
		const cache = await caches.open(WASM_CACHE_NAME);
		if (localStorage.getItem(WASM_VERSION_KEY) !== CURRENT_WASM_VERSION) {
			return null;
		}
		const cachedResponse = await cache.match(WASM_URL);
		return cachedResponse ? await cachedResponse.arrayBuffer() : null;
	} catch {
		return null;
	}
}

async function cacheWasmFile(response) {
	if (!('caches' in window)) return;
	try {
		const cache = await caches.open(WASM_CACHE_NAME);
		await cache.put(WASM_URL, response.clone());
		localStorage.setItem(WASM_VERSION_KEY, CURRENT_WASM_VERSION);
	} catch {
		// Best-effort cache
	}
}

export async function initWasm() {
	if (wasmInstance) return wasmInstance;
	if (wasmInitPromise) return wasmInitPromise;

	wasmInitPromise = (async () => {
		try {
			const Go = await loadWasmExecutor();
			const go = new Go();
			const cached = await getCachedWasm();

			if (cached) {
				const mod = await WebAssembly.compile(cached);
				const inst = await WebAssembly.instantiate(mod, go.importObject);
				go.run(inst);
			} else {
				try {
					const response = await fetch(WASM_URL, { headers: { Accept: 'application/wasm' } });
					if (!response.ok) throw new Error(`Failed to fetch WASM: ${response.status}`);
					await cacheWasmFile(response);
					const result = await WebAssembly.instantiateStreaming(response.clone(), go.importObject);
					go.run(result.instance);
				} catch {
					const response = await fetch(WASM_URL);
					if (!response.ok) throw new Error(`Failed to fetch WASM: ${response.status}`);
					const buf = await response.arrayBuffer();
					await cacheWasmFile(new Response(buf, { headers: { 'Content-Type': 'application/wasm' } }));
					const mod = await WebAssembly.compile(buf);
					const inst = await WebAssembly.instantiate(mod, go.importObject);
					go.run(inst);
				}
			}

			for (let i = 0; i < 50; i++) {
				if (window.goEncryption) {
					wasmInstance = window.goEncryption;
					return wasmInstance;
				}
				await new Promise((r) => setTimeout(r, 20));
			}
			throw new Error('goEncryption not initialized');
		} catch (err) {
			wasmInstance = null;
			wasmInitPromise = null;
			throw err;
		}
	})();

	return wasmInitPromise;
}

export function getWasm() {
	return wasmInstance;
}

export async function generateKey() {
	const w = await initWasm();
	const keySize = parseInt(config.key_size, 10) || 256;
	const res = w.generateKey(keySize);
	if (res instanceof Error) throw res;
	return res;
}

export async function generatePassphrase() {
	const w = await initWasm();
	const words = parseInt(config.passphrase_words, 10) || 4;
	const res = w.generatePassphrase(words);
	if (res instanceof Error) throw res;
	return res;
}

export async function generateHmacToken(fileId, key) {
	const w = await initWasm();
	const res = w.generateHmacToken(fileId, key);
	if (res instanceof Error) throw res;
	return res;
}

export async function deriveFromPassphrase(passphrase) {
	const w = await initWasm();
	const keySize = parseInt(config.key_size, 10) || 256;
	const res = w.deriveFromPassphrase(passphrase, keySize);
	if (res instanceof Error) throw res;
	return res;
}
