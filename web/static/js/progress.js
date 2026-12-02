import { formatEta } from './bootstrap.js';

export class SmoothProgress {
	constructor(onUpdate) {
		this.onUpdate = onUpdate;
		this.display = 0;
		this.target = 0;
		this.eta = '';
		this.startTime = 0;
		this.rafId = 0;
	}

	begin() {
		this.stop();
		this.display = 0;
		this.target = 0;
		this.eta = '';
		this.startTime = Date.now();
		this.emit();
	}

	set(pct) {
		const clamped = Math.max(0, Math.min(100, pct));
		if (clamped > this.target) {
			this.target = clamped;
			if (this.startTime > 0 && clamped >= 2 && clamped < 100) {
				const elapsedSec = (Date.now() - this.startTime) / 1000;
				if (elapsedSec >= 0.6) {
					const remainingSec = (elapsedSec / clamped) * (100 - clamped);
					this.eta = formatEta(remainingSec);
				}
			}
			this.startLoop();
		}
	}

	complete() {
		this.stop();
		this.target = 100;
		this.display = 100;
		this.eta = '';
		this.emit();
	}

	reset() {
		this.stop();
		this.display = 0;
		this.target = 0;
		this.eta = '';
		this.startTime = 0;
		this.emit();
	}

	startLoop() {
		if (this.rafId) return;
		const tick = () => {
			const diff = this.target - this.display;
			if (diff <= 0.15) {
				this.display = this.target;
				this.rafId = 0;
				this.emit();
				return;
			}
			this.display += diff * 0.22;
			this.emit();
			this.rafId = requestAnimationFrame(tick);
		};
		this.rafId = requestAnimationFrame(tick);
	}

	stop() {
		if (this.rafId) {
			cancelAnimationFrame(this.rafId);
			this.rafId = 0;
		}
	}

	emit() {
		this.onUpdate?.(this.display, this.eta);
	}
}
