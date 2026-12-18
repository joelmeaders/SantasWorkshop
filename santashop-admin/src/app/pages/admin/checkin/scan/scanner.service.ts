import { AlertController } from '@santashop/core/ui';
import { signal, computed, Injectable, inject } from '@angular/core';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { readPreference, savePreference } from '@santashop/core/admin';

const cameraPreferenceKey = 'santashop-admin-scanner-camera';

@Injectable()
export class ScannerService {
	private readonly alertController = inject(AlertController);
	private preferredDeviceId = readPreference(cameraPreferenceKey);
	public readonly formatsEnabled: number[] = [11];
	public readonly hasPermissions = signal(false);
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

	public selectInitialDevice(): void {
		// Select before starting a stream, so a broken default camera cannot override the preference.
		const devices = this.availableDevices() ?? [];
		const preferred = devices.find((device) => device.deviceId === this.preferredDeviceId);
		const rear = devices.find((device) => /back|trás|rear|traseira|environment|ambiente/i.test(device.label));
		this.setCurrentDevice(preferred ?? rear ?? devices.at(-1));
	}

	public onDeviceSelectChange(id?: string): void {
		if (id == null || id === this.currentDevice()?.deviceId) return;
		const device = this.availableDevices()?.find((entry) => entry.deviceId === id);
		if (!device && id !== '') return;
		if (device) {
			// Store only the opaque ID locally, never camera labels or scanned data.
			this.preferredDeviceId = device.deviceId;
			savePreference(cameraPreferenceKey, device.deviceId);
		}
		this.setCurrentDevice(device);
	}

	public onDeviceChange(device: MediaDeviceInfo): void {
		this.setCurrentDevice(device);
	}

	public onHasPermission(value: boolean): void {
		this.hasPermissions.set(value);
	}

	public async onScanError(error: { name?: string; message?: string }): Promise<void> {
		await presentAdminAlert(this.alertController, () => ({
			header: 'Error', subHeader: error.name, message: error.message, buttons: ['Ok'],
		}));
		this.setCurrentDevice(undefined);
	}
}
