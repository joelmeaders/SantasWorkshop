import { deferred } from '../../../../../../../test-helpers/vitest';
import { QrScanner } from 'oqr-scanner';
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

	it('publishes camera availability and the selected device', () => {
		const service = TestBed.inject(ScannerService);
		const cameras = [camera('front'), camera('rear')];

		service.onCamerasFound(cameras);
		service.onDeviceSelectChange('rear');

		expect(service.availableDevices()).toEqual(cameras);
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

	it('never opens a camera after staff leave during discovery', async () => {
		const service = TestBed.inject(ScannerService);
		const video = document.createElement('video');
		const start = vi.spyOn(QrScanner.prototype, 'start').mockResolvedValue();
		vi.spyOn(QrScanner, 'listCameras').mockResolvedValue([camera('rear')]);
		const pending = service.start(video, { onScan: vi.fn(), onError: vi.fn() });
		service.stop();
		await pending;
		expect(start).not.toHaveBeenCalled();
		expect(service.availableDevices()).toBeUndefined();
	});

	it('releases a late permission grant without attaching a preview or reporting an error', async () => {
		const service = TestBed.inject(ScannerService);
		const video = document.createElement('video');
		const grant = deferred<MediaStream>();
		const stream = document.createElement('canvas').captureStream();
		const [track] = stream.getVideoTracks();
		const onError = vi.fn();
		vi.spyOn(navigator.mediaDevices, 'enumerateDevices').mockResolvedValue([]);
		const request = vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockReturnValue(grant.promise);
		const pending = service.start(video, { onScan: vi.fn(), onError });
		await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
		service.stop();
		grant.resolve(stream);
		await pending;

		expect(track.readyState).toBe('ended');
		expect(video.srcObject).toBeNull();
		expect(service.availableDevices()).toBeUndefined();
		expect(onError).not.toHaveBeenCalled();
	});

	it('opens the saved camera directly and switches only for a new, available choice', async () => {
		localStorage.setItem(preferenceKey, 'front');
		const service = TestBed.inject(ScannerService);
		const video = document.createElement('video');
		const start = vi.spyOn(QrScanner.prototype, 'start').mockResolvedValue();
		vi.spyOn(QrScanner, 'listCameras').mockResolvedValue([camera('front'), camera('rear')]);
		await service.start(video, { onScan: vi.fn(), onError: vi.fn() });
		expect(service.hasPermissions()).toBe(true);
		expect(start).toHaveBeenCalledExactlyOnceWith({ deviceId: 'front' });
		service.onDeviceSelectChange('missing');
		service.onDeviceSelectChange('rear');
		service.onDeviceSelectChange('rear');
		expect(start).toHaveBeenCalledTimes(2);
		expect(start).toHaveBeenLastCalledWith({ deviceId: 'rear' });
	});

	it('restores a saved choice after automatic startup without saving the default', () => {
		localStorage.setItem(preferenceKey, 'rear');
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front'), camera('rear')]);
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('rear');
		expect(localStorage.getItem(preferenceKey)).toBe('rear');
		service.onDeviceSelectChange('front');
		expect(localStorage.getItem(preferenceKey)).toBe('front');
		service.setCurrentDevice(undefined);
		service.selectInitialDevice();
		expect(service.deviceId()).toBe('front');
	});

	it('keeps the available default when the saved camera is disconnected', () => {
		localStorage.setItem(preferenceKey, 'missing');
		const service = TestBed.inject(ScannerService);
		service.onCamerasFound([camera('front')]);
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
