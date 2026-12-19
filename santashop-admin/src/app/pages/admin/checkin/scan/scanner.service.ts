import { QrScanner, type ScannerOptions } from 'oqr-scanner';
import { AlertController } from '@santashop/core/ui';
import { signal, computed, Injectable, inject } from '@angular/core';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { readPreference, savePreference } from '@santashop/core/admin';

const cameraPreferenceKey = 'santashop-admin-scanner-camera';

@Injectable()
export class ScannerService {
	private readonly alertController = inject(AlertController);
	private preferredDeviceId = readPreference(cameraPreferenceKey);
	private scanner?: QrScanner;
	private reportError?: (error: unknown) => void;
	public readonly hasPermissions = signal<boolean | undefined>(undefined);
	public readonly availableDevices = signal<MediaDeviceInfo[] | undefined>(undefined);
	public readonly currentDevice = signal<MediaDeviceInfo | undefined>(undefined, {
		equal: (previous, next) => previous?.deviceId === next?.deviceId,
	});
	public readonly deviceId = computed(() => this.currentDevice()?.deviceId ?? '');

	public setCurrentDevice(device: MediaDeviceInfo | undefined): void {
		this.currentDevice.set(device);
	}

	public onCamerasFound(devices: MediaDeviceInfo[]): void {
		this.availableDevices.set(devices);
	}

	public selectInitialDevice(activeId?: string): void {
		// Prefer the saved camera even when the browser initially opens another one.
		const devices = this.availableDevices() ?? [];
		const preferred = devices.find((device) => device.deviceId === this.preferredDeviceId);
		const rear = devices.find((device) => /back|trás|rear|traseira|environment|ambiente/i.test(device.label));
		const active = devices.find(device => device.deviceId === activeId);
		this.setCurrentDevice(preferred ?? active ?? rear ?? devices.at(-1));
	}

	public onDeviceSelectChange(id?: string): void {
		if (id == null || id === this.currentDevice()?.deviceId) return;
		const device = this.availableDevices()?.find((entry) => entry.deviceId === id);
		if (!device && id !== '') return;
		if (device) {
			// Store only the opaque ID locally, never camera labels or scanned data.
			this.preferredDeviceId = device.deviceId;
			savePreference(cameraPreferenceKey, device.deviceId);
			void this.scanner?.start({ deviceId: id }).catch(this.reportError);
		}
		this.setCurrentDevice(device);
	}

	public async start(
		video: HTMLVideoElement,
		options: Required<Pick<ScannerOptions, 'onScan' | 'onError'>>,
	): Promise<void> {
		const scanner = new QrScanner(video, options);
		this.scanner = scanner;
		this.reportError = options.onError;
		try {
			let devices = await QrScanner.listCameras();
			if (this.scanner !== scanner) return;

			// Browsers can hide device IDs until the first permission grant.
			if (!devices.some(device => device.deviceId)) {
				await scanner.start();
				if (this.scanner !== scanner) return;
				devices = await QrScanner.listCameras();
				if (this.scanner !== scanner) return;
			}
			this.onCamerasFound(devices);
			const stream = video.srcObject;
			const activeId = stream instanceof MediaStream
				? stream.getVideoTracks()[0]?.getSettings().deviceId
				: undefined;
			this.selectInitialDevice(activeId);
			const deviceId = this.deviceId();
			if (deviceId && deviceId !== activeId) await scanner.start({ deviceId });
			if (this.scanner === scanner) this.hasPermissions.set(true);
		} catch (error) {
			if (this.scanner === scanner) {
				scanner.stop();
				options.onError(error);
			}
		}
	}

	public stop(): void {
		this.scanner?.stop();
		this.scanner = undefined;
		this.reportError = undefined;
	}

	public async onScanError(error: { name?: string; message?: string }): Promise<void> {
		this.setCurrentDevice(undefined);
		await presentAdminAlert(this.alertController, () => ({
			header: 'Error', subHeader: error.name, message: error.message, buttons: ['Ok'],
		}));
	}
}
