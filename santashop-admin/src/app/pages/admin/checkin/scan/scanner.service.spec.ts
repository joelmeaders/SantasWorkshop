import { AlertController } from '@santashop/core/ui';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScannerService } from './scanner.service';

describe('ScannerService', () => {
	const present = vi.fn().mockResolvedValue(undefined);
	const createAlert = vi.fn().mockResolvedValue({ present });

	const camera = (deviceId: string): MediaDeviceInfo => ({
		deviceId,
		groupId: 'camera-group',
		kind: 'videoinput',
		label: `Camera ${deviceId}`,
		toJSON: () => ({}),
	});

	const preferenceKey = 'santashop-admin-scanner-camera';
	afterEach(() => {
		localStorage.removeItem(preferenceKey);
		vi.restoreAllMocks();
	});
	beforeEach(() => {
		localStorage.removeItem(preferenceKey);
		present.mockClear();
		createAlert.mockClear();
		TestBed.configureTestingModule({
			providers: [
				ScannerService,
				{
					provide: AlertController,
					useValue: { create: createAlert },
				},
			],
		});
	});

	it('publishes camera availability, permission, and the selected device', () => {
		const service = TestBed.inject(ScannerService);
		const cameras = [camera('front'), camera('rear')];

		service.onCamerasFound(cameras);
		service.onHasPermission(true);
		service.onDeviceSelectChange('rear');

		expect(service.availableDevices()).toEqual(cameras);
		expect(service.hasPermissions()).toBe(
			true,
		);
		expect(service.deviceId()).toBe('rear');
		expect(service.currentDevice()).toBe(
			cameras[1],
		);
	});

	it('ignores an absent selection and preserves the current camera', () => {
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front')]);
		service.onDeviceSelectChange('front');

		service.onDeviceSelectChange();

		expect(service.deviceId()).toBe('front');
	});

	it('accepts hardware-originated device changes', () => {
		const service = TestBed.inject(ScannerService);
		const rearCamera = camera('rear');

		service.onDeviceChange(rearCamera);

		expect(service.currentDevice()).toBe(
			rearCamera,
		);
	});

	it('restores a saved choice after automatic startup without saving the default', () => {
		localStorage.setItem(preferenceKey, 'rear');
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front'), camera('rear')]);
		service.onDeviceChange(camera('front'));
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('rear');
		expect(localStorage.getItem(preferenceKey)).toBe('rear');
		service.onDeviceSelectChange('front');
		expect(localStorage.getItem(preferenceKey)).toBe('front');
		service.setCurrentDevice(undefined);
		service.onDeviceChange(camera('rear'));
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('front');
	});

	it('keeps the available default when the saved camera is disconnected', () => {
		localStorage.setItem(preferenceKey, 'missing');
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front')]);
		service.onDeviceChange(camera('front'));
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('front');
		service.onDeviceSelectChange('unknown');
		expect(service.deviceId()).toBe('front');
		expect(localStorage.getItem(preferenceKey)).toBe('missing');
	});

	it('works without persistent storage and retains the choice for this session', () => {
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('blocked');
		});
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('blocked');
		});
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front'), camera('rear')]);
		service.onDeviceSelectChange('rear');
		service.setCurrentDevice(undefined);
		service.onDeviceChange(camera('front'));
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('rear');
	});

	it('handles an empty device list without forgetting the preferred camera', () => {
		localStorage.setItem(preferenceKey, 'rear');
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([]);
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('');
		expect(localStorage.getItem(preferenceKey)).toBe('rear');
	});

	it('shows scan errors and clears the selected device', async () => {
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front')]);
		service.onDeviceSelectChange('front');

		await service.onScanError({
			name: 'NotReadableError',
			message: 'Camera is busy',
		});

		expect(createAlert).toHaveBeenCalledWith({
			header: 'Error',
			subHeader: 'NotReadableError',
			message: 'Camera is busy',
			buttons: ['Ok'],
		});
		expect(present).toHaveBeenCalled();
		expect(service.deviceId()).toBe('');
	});
});
