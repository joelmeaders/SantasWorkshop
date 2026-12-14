import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AlertController } from '@ionic/angular/standalone';
import { BehaviorSubject, distinctUntilChanged, map } from 'rxjs';
import { presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { readAdminPreference, saveAdminPreference } from '../../../../shared/preferences/admin-theme.service';

const cameraPreferenceKey = 'santashop-admin-scanner-camera';

@Injectable()
export class ScannerService {
	private readonly alertController = inject(AlertController);
	private preferredDeviceId = readAdminPreference(cameraPreferenceKey);
	private readonly hasPermissions = new BehaviorSubject(false);
	private readonly availableDevices = new BehaviorSubject<MediaDeviceInfo[] | undefined>(undefined);
	private readonly currentDevice = new BehaviorSubject<MediaDeviceInfo | undefined>(undefined);

	public readonly formatsEnabled: number[] = [11];
	public readonly $hasPermissions = this.hasPermissions.pipe(takeUntilDestroyed());
	public readonly $availableDevices = this.availableDevices.pipe(takeUntilDestroyed());
	public readonly $currentDevice = this.currentDevice.pipe(
		distinctUntilChanged((previous, next) => previous?.deviceId === next?.deviceId),
		takeUntilDestroyed(),
	);
	public readonly $deviceToUse = this.$currentDevice;
	public readonly $deviceId = this.currentDevice.pipe(map((device) => device?.deviceId ?? ''), takeUntilDestroyed());

	public setCurrentDevice(device: MediaDeviceInfo | undefined): void {
		this.currentDevice.next(device);
	}

	public onCamerasFound(devices: MediaDeviceInfo[]): void {
		this.availableDevices.next(devices);
	}

	public selectInitialDevice(): void {
		// Select before starting a stream, so a broken default camera cannot override the preference.
		const devices = this.availableDevices.value ?? [];
		const preferred = devices.find((device) => device.deviceId === this.preferredDeviceId);
		const rear = devices.find((device) => /back|trás|rear|traseira|environment|ambiente/i.test(device.label));
		this.setCurrentDevice(preferred ?? rear ?? devices.at(-1));
	}

	public onDeviceSelectChange(event: { detail?: { value?: string } }): void {
		const id = event?.detail?.value;
		if (id == null || id === this.currentDevice.value?.deviceId) return;
		const device = this.availableDevices.value?.find((entry) => entry.deviceId === id);
		if (!device && id !== '') return;
		if (device) {
			// Store only the opaque ID locally, never camera labels or scanned data.
			this.preferredDeviceId = device.deviceId;
			saveAdminPreference(cameraPreferenceKey, device.deviceId);
		}
		this.setCurrentDevice(device);
	}

	public onDeviceChange(device: MediaDeviceInfo): void {
		if (this.currentDevice.value?.deviceId !== device?.deviceId) this.setCurrentDevice(device);
	}

	public onHasPermission(value: boolean): void {
		this.hasPermissions.next(value);
	}

	public async onScanError(error: { name?: string; message?: string }): Promise<void> {
		await presentAdminAlert(this.alertController, () => ({
			header: 'Error', subHeader: error.name, message: error.message, buttons: ['Ok'],
		}));
		this.setCurrentDevice(undefined);
	}
}
