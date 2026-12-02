/**
 * Minimal, zero-dependency ISO/IEC 18004 QR Code generator (Byte mode, EC Level M, Versions 1-15).
 * Runs 100% locally in the browser so secret share URLs (#key= / #passphrase=) never leave the device.
 */

const EC_M_TABLE = [
	[0, 0, 0, 0, 0],
	[10, 1, 16, 0, 0],
	[16, 1, 28, 0, 0],
	[26, 1, 44, 0, 0],
	[18, 2, 32, 0, 0],
	[24, 2, 43, 0, 0],
	[16, 4, 27, 0, 0],
	[18, 4, 31, 0, 0],
	[22, 2, 38, 2, 39],
	[22, 3, 36, 2, 37],
	[26, 4, 43, 1, 44],
	[30, 1, 50, 4, 51],
	[22, 6, 36, 2, 37],
	[22, 8, 37, 1, 38],
	[24, 4, 40, 5, 41],
	[24, 5, 41, 5, 42]
];

const ALIGNMENT_PATTERNS = [
	[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
	[6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
	[6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
	let x = 1;
	for (let i = 0; i < 255; i++) {
		GF_EXP[i] = x;
		GF_LOG[x] = i;
		x <<= 1;
		if (x & 0x100) x ^= 0x11d;
	}
	for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
	if (a === 0 || b === 0) return 0;
	return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
	let poly = new Uint8Array([1]);
	for (let i = 0; i < degree; i++) {
		const next = new Uint8Array(poly.length + 1);
		const factor = GF_EXP[i];
		for (let j = 0; j < poly.length; j++) {
			next[j] ^= poly[j];
			next[j + 1] ^= gfMul(poly[j], factor);
		}
		poly = next;
	}
	return poly;
}

function rsComputeRemainder(data, ecLen) {
	const gen = rsGeneratorPoly(ecLen);
	const rem = new Uint8Array(ecLen);
	for (let i = 0; i < data.length; i++) {
		const factor = data[i] ^ rem[0];
		for (let j = 0; j < ecLen - 1; j++) {
			rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
		}
		rem[ecLen - 1] = gfMul(gen[ecLen], factor);
	}
	return rem;
}

function selectVersion(byteLen) {
	for (let v = 1; v < EC_M_TABLE.length; v++) {
		const [, g1, g1Data, g2, g2Data] = EC_M_TABLE[v];
		const totalDataCodewords = g1 * g1Data + g2 * g2Data;
		const countBits = v <= 9 ? 8 : 16;
		if (4 + countBits + byteLen * 8 <= totalDataCodewords * 8) return v;
	}
	throw new Error('QR payload too long');
}

function encodeDataCodewords(bytes, version) {
	const [, g1, g1Data, g2, g2Data] = EC_M_TABLE[version];
	const totalDataCodewords = g1 * g1Data + g2 * g2Data;
	const capacityBits = totalDataCodewords * 8;
	const bits = [];
	const pushBits = (val, len) => {
		for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
	};

	pushBits(0b0100, 4);
	pushBits(bytes.length, version <= 9 ? 8 : 16);
	for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

	const termLen = Math.min(4, capacityBits - bits.length);
	for (let i = 0; i < termLen; i++) bits.push(0);
	while (bits.length % 8 !== 0) bits.push(0);

	const out = new Uint8Array(totalDataCodewords);
	const byteCount = bits.length / 8;
	for (let i = 0; i < byteCount; i++) {
		let b = 0;
		for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
		out[i] = b;
	}
	for (let i = byteCount, padIdx = 0; i < totalDataCodewords; i++, padIdx++) {
		out[i] = padIdx % 2 === 0 ? 0xec : 0x11;
	}
	return out;
}

function interleaveBlocks(data, version) {
	const [ecLen, g1, g1Data, g2, g2Data] = EC_M_TABLE[version];
	const dataBlocks = [];
	const ecBlocks = [];
	let offset = 0;
	for (let i = 0; i < g1; i++) {
		const block = data.slice(offset, offset + g1Data);
		offset += g1Data;
		dataBlocks.push(block);
		ecBlocks.push(rsComputeRemainder(block, ecLen));
	}
	for (let i = 0; i < g2; i++) {
		const block = data.slice(offset, offset + g2Data);
		offset += g2Data;
		dataBlocks.push(block);
		ecBlocks.push(rsComputeRemainder(block, ecLen));
	}
	const result = new Uint8Array(data.length + (g1 + g2) * ecLen);
	let pos = 0;
	const maxDataLen = Math.max(g1Data, g2Data);
	for (let i = 0; i < maxDataLen; i++) {
		for (const block of dataBlocks) if (i < block.length) result[pos++] = block[i];
	}
	for (let i = 0; i < ecLen; i++) {
		for (const block of ecBlocks) result[pos++] = block[i];
	}
	return result;
}

function computeFormatBits(mask) {
	const data = (0b00 << 3) | (mask & 0x7);
	let rem = data << 10;
	for (let i = 14; i >= 10; i--) {
		if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
	}
	return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
	let rem = version << 12;
	for (let i = 17; i >= 12; i--) {
		if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
	}
	return (version << 12) | rem;
}

function drawFunctionPatterns(version) {
	const size = version * 4 + 17;
	const modules = Array.from({ length: size }, () => Array(size).fill(false));
	const isFunction = Array.from({ length: size }, () => Array(size).fill(false));
	const setFn = (r, c, dark) => {
		if (r < 0 || r >= size || c < 0 || c >= size) return;
		modules[r][c] = dark;
		isFunction[r][c] = true;
	};

	for (let i = 0; i < size; i++) {
		setFn(6, i, i % 2 === 0);
		setFn(i, 6, i % 2 === 0);
	}

	const drawFinder = (top, left) => {
		for (let dr = -1; dr <= 7; dr++) {
			for (let dc = -1; dc <= 7; dc++) {
				const r = top + dr;
				const c = left + dc;
				if (r < 0 || r >= size || c < 0 || c >= size) continue;
				const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
				const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
				const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
				setFn(r, c, inOuter && (onBorder || inCenter));
			}
		}
	};
	drawFinder(0, 0);
	drawFinder(0, size - 7);
	drawFinder(size - 7, 0);

	const coords = ALIGNMENT_PATTERNS[version];
	for (let i = 0; i < coords.length; i++) {
		for (let j = 0; j < coords.length; j++) {
			const isCorner =
				(i === 0 && j === 0) ||
				(i === 0 && j === coords.length - 1) ||
				(i === coords.length - 1 && j === 0);
			if (isCorner) continue;
			const cr = coords[i];
			const cc = coords[j];
			for (let dr = -2; dr <= 2; dr++) {
				for (let dc = -2; dc <= 2; dc++) {
					const dist = Math.max(Math.abs(dr), Math.abs(dc));
					setFn(cr + dr, cc + dc, dist === 0 || dist === 2);
				}
			}
		}
	}

	for (let i = 0; i <= 8; i++) {
		if (i !== 6) {
			setFn(8, i, false);
			setFn(i, 8, false);
		}
	}
	for (let i = size - 8; i < size; i++) {
		setFn(8, i, false);
		setFn(i, 8, false);
	}
	setFn(size - 8, 8, true);

	if (version >= 7) {
		const vBits = computeVersionBits(version);
		for (let i = 0; i < 18; i++) {
			const bit = ((vBits >>> i) & 1) !== 0;
			const a = size - 11 + (i % 3);
			const b = Math.floor(i / 3);
			setFn(a, b, bit);
			setFn(b, a, bit);
		}
	}
	return { modules, isFunction, size };
}

function drawFormatBits(modules, size, mask) {
	const bits = computeFormatBits(mask);
	for (let i = 0; i <= 5; i++) modules[8][i] = ((bits >>> (14 - i)) & 1) !== 0;
	modules[8][7] = ((bits >>> 8) & 1) !== 0;
	modules[8][8] = ((bits >>> 7) & 1) !== 0;
	modules[7][8] = ((bits >>> 6) & 1) !== 0;
	for (let i = 9; i < 15; i++) modules[14 - i][8] = ((bits >>> (14 - i)) & 1) !== 0;
	for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = ((bits >>> i) & 1) !== 0;
	for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = ((bits >>> i) & 1) !== 0;
	modules[size - 8][8] = true;
}

function placeCodewords(modules, isFunction, size, codewords) {
	let bitIdx = 0;
	const totalBits = codewords.length * 8;
	let upward = true;
	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let vert = 0; vert < size; vert++) {
			const r = upward ? size - 1 - vert : vert;
			for (let j = 0; j < 2; j++) {
				const c = right - j;
				if (!isFunction[r][c]) {
					let dark = false;
					if (bitIdx < totalBits) {
						dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
						bitIdx++;
					}
					modules[r][c] = dark;
				}
			}
		}
		upward = !upward;
	}
}

function maskBit(mask, r, c) {
	switch (mask) {
		case 0: return (r + c) % 2 === 0;
		case 1: return r % 2 === 0;
		case 2: return c % 3 === 0;
		case 3: return (r + c) % 3 === 0;
		case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
		case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
		case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
		case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
		default: return false;
	}
}

function applyMask(base, isFunction, size, mask) {
	const out = Array.from({ length: size }, (_, r) => {
		const row = base[r].slice();
		for (let c = 0; c < size; c++) {
			if (!isFunction[r][c] && maskBit(mask, r, c)) row[c] = !row[c];
		}
		return row;
	});
	drawFormatBits(out, size, mask);
	return out;
}

function penaltyScore(modules, size) {
	let score = 0;
	for (let r = 0; r < size; r++) {
		let runColor = modules[r][0], runLen = 1;
		for (let c = 1; c < size; c++) {
			if (modules[r][c] === runColor) runLen++;
			else { if (runLen >= 5) score += 3 + (runLen - 5); runColor = modules[r][c]; runLen = 1; }
		}
		if (runLen >= 5) score += 3 + (runLen - 5);
	}
	for (let c = 0; c < size; c++) {
		let runColor = modules[0][c], runLen = 1;
		for (let r = 1; r < size; r++) {
			if (modules[r][c] === runColor) runLen++;
			else { if (runLen >= 5) score += 3 + (runLen - 5); runColor = modules[r][c]; runLen = 1; }
		}
		if (runLen >= 5) score += 3 + (runLen - 5);
	}
	for (let r = 0; r < size - 1; r++) {
		for (let c = 0; c < size - 1; c++) {
			const v = modules[r][c];
			if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) score += 3;
		}
	}
	const patA = [true, false, true, true, true, false, true, false, false, false, false];
	const patB = [false, false, false, false, true, false, true, true, true, false, true];
	for (let r = 0; r < size; r++) {
		for (let c = 0; c <= size - 11; c++) {
			let mA = true, mB = true;
			for (let k = 0; k < 11; k++) {
				if (modules[r][c + k] !== patA[k]) mA = false;
				if (modules[r][c + k] !== patB[k]) mB = false;
			}
			if (mA || mB) score += 40;
		}
	}
	for (let c = 0; c < size; c++) {
		for (let r = 0; r <= size - 11; r++) {
			let mA = true, mB = true;
			for (let k = 0; k < 11; k++) {
				if (modules[r + k][c] !== patA[k]) mA = false;
				if (modules[r + k][c] !== patB[k]) mB = false;
			}
			if (mA || mB) score += 40;
		}
	}
	let darkCount = 0;
	for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (modules[r][c]) darkCount++;
	const pct = (darkCount * 100) / (size * size);
	score += Math.floor(Math.abs(pct - 50) / 5) * 10;
	return score;
}

export function generateQrMatrix(text) {
	const bytes = new TextEncoder().encode(text);
	const version = selectVersion(bytes.length);
	const dataCodewords = encodeDataCodewords(bytes, version);
	const finalCodewords = interleaveBlocks(dataCodewords, version);
	const { modules: base, isFunction, size } = drawFunctionPatterns(version);
	placeCodewords(base, isFunction, size, finalCodewords);

	let bestPenalty = Infinity;
	let bestModules = base;
	for (let mask = 0; mask < 8; mask++) {
		const candidate = applyMask(base, isFunction, size, mask);
		const p = penaltyScore(candidate, size);
		if (p < bestPenalty) {
			bestPenalty = p;
			bestModules = candidate;
		}
	}
	return { size, version, modules: bestModules };
}

function isFinderRegion(r, c, n) {
	return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
}

export function renderQrInto(container, value, size = 124, title = '') {
	container.textContent = '';
	if (!value) return;
	try {
		const { size: n, modules } = generateQrMatrix(value);
		const quiet = 3;
		const total = n + quiet * 2;
		const ns = 'http://www.w3.org/2000/svg';
		const svg = document.createElementNS(ns, 'svg');
		svg.setAttribute('viewBox', `0 0 ${total} ${total}`);
		svg.setAttribute('width', String(size));
		svg.setAttribute('height', String(size));
		svg.setAttribute('role', 'img');
		svg.setAttribute('shape-rendering', 'geometricPrecision');
		svg.setAttribute('aria-label', title || 'QR code');

		const bg = document.createElementNS(ns, 'rect');
		bg.setAttribute('x', '0');
		bg.setAttribute('y', '0');
		bg.setAttribute('width', String(total));
		bg.setAttribute('height', String(total));
		bg.setAttribute('rx', '2');
		bg.setAttribute('fill', '#ffffff');
		svg.appendChild(bg);

		// Rounded finder rings with filled circular centers
		const finders = [
			{ x: quiet, y: quiet },
			{ x: quiet + n - 7, y: quiet },
			{ x: quiet, y: quiet + n - 7 }
		];
		for (const pos of finders) {
			const ring = document.createElementNS(ns, 'rect');
			ring.setAttribute('x', String(pos.x + 0.5));
			ring.setAttribute('y', String(pos.y + 0.5));
			ring.setAttribute('width', '6');
			ring.setAttribute('height', '6');
			ring.setAttribute('rx', '1.85');
			ring.setAttribute('fill', 'none');
			ring.setAttribute('stroke', '#166534');
			ring.setAttribute('stroke-width', '1');
			svg.appendChild(ring);

			const dot = document.createElementNS(ns, 'circle');
			dot.setAttribute('cx', String(pos.x + 3.5));
			dot.setAttribute('cy', String(pos.y + 3.5));
			dot.setAttribute('r', '1.5');
			dot.setAttribute('fill', '#166534');
			svg.appendChild(dot);
		}

		// Circular data modules
		for (let r = 0; r < n; r++) {
			for (let c = 0; c < n; c++) {
				if (modules[r][c] && !isFinderRegion(r, c, n)) {
					const circle = document.createElementNS(ns, 'circle');
					circle.setAttribute('cx', String(c + quiet + 0.5));
					circle.setAttribute('cy', String(r + quiet + 0.5));
					circle.setAttribute('r', '0.48');
					circle.setAttribute('fill', '#166534');
					svg.appendChild(circle);
				}
			}
		}

		container.appendChild(svg);
	} catch (err) {
		console.warn('QR render failed:', err);
	}
}
