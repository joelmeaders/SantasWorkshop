import { DestroyRef, inject } from '@angular/core';

/** Only the current selection can update the page. Schedule another read after this one completes. */
export class StatusPoller<T> {
	private readonly destroyRef = inject(DestroyRef);
	private timer?: ReturnType<typeof setTimeout>;
	private version = 0;

	constructor(
		private readonly delay: number,
		private readonly read: (id: string) => Promise<T>,
		private readonly update: (value: T) => boolean,
		private readonly failed: (error: unknown) => void,
	) {
		this.destroyRef.onDestroy(() => this.stop());
	}

	public stop(): void {
		this.version++;
		clearTimeout(this.timer);
	}

	public async start(id: string, immediate = true): Promise<void> {
		this.stop();
		if (this.destroyRef.destroyed) return;
		const version = this.version;
		const schedule = (): void => {
			this.timer = setTimeout(() => void poll(), this.delay);
		};
		const poll = async (): Promise<void> => {
			try {
				const value = await this.read(id);
				if (version === this.version && this.update(value)) schedule();
			} catch (error) {
				if (version === this.version) this.failed(error);
			}
		};
		if (immediate) await poll();
		else schedule();
	}
}
