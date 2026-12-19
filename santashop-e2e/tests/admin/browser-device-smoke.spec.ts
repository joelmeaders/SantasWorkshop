import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { chromium, devices, type Browser } from '@playwright/test';
import { e2eDateTime } from '../../fixtures/season';
import {
	defaultAdminAccount,
	signInAdminViaUi,
} from '../../fixtures/admin-helpers';
import { test, expect } from '../../fixtures/test-fixtures';

// QR modules for the synthetic test registration E2ECAM01, generated with qrcode.
const cameraCode = 'E2ECAM01';
const qrModules = [
	'111111100100001111111',
	'100000101001101000001',
	'101110100000101011101',
	'101110100111101011101',
	'101110101111101011101',
	'100000100001001000001',
	'111111101010101111111',
	'000000000110000000000',
	'101010100100100010010',
	'101100000111010100010',
	'100010110001011101100',
	'101101000101110111001',
	'100010101101011100111',
	'000000001010001100011',
	'111111100100100010101',
	'100000100110001100010',
	'101110101110101001011',
	'101110100111010100010',
	'101110101101011010001',
	'100000100111110101011',
	'111111101011011010101',
];

// Build a small monochrome YUV4MPEG2 clip for Chromium's fake camera.
// The QR has a white quiet zone and the clip repeats while the scanner reads.
const cameraVideo = (): Buffer => {
	const width = 320;
	const height = 240;
	const scale = 8;
	const y = Buffer.alloc(width * height, 235);
	const xStart = (width - qrModules.length * scale) / 2;
	const yStart = (height - qrModules.length * scale) / 2;
	for (const [row, modules] of qrModules.entries()) {
		for (let col = 0; col < modules.length; col++) {
			if (modules[col] !== '1') continue;
			for (let pixel = 0; pixel < scale; pixel++) {
				const start =
					(yStart + row * scale + pixel) * width +
					xStart +
					col * scale;
				y.fill(16, start, start + scale);
			}
		}
	}
	const frame = Buffer.concat([
		Buffer.from('FRAME\n'),
		y,
		Buffer.alloc((width * height) / 2, 128),
	]);
	return Buffer.concat([
		Buffer.from('YUV4MPEG2 W320 H240 F30:1 Ip A1:1 C420jpeg\n'),
		...Array(15).fill(frame),
	]);
};

test.describe('staff browser and device compatibility', () => {
	test.beforeEach(async ({ clearData }) => {
		await clearData();
	});

	test('BROWSER-ADMIN-001 keeps sign-in and manual scan entry usable when camera access fails', async ({
		page,
		browserName,
		seedAdminUser,
		seedPublicParams,
	}) => {
		await page.addInitScript(() => {
			if (!navigator.mediaDevices?.getUserMedia) return;
			Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
				configurable: true,
				value: async () => {
					document.documentElement.dataset[
						'cameraPermissionRequested'
					] = 'true';
					throw new DOMException(
						'Camera permission denied',
						'NotAllowedError',
					);
				},
			});
		});
		const account = defaultAdminAccount();
		await seedPublicParams({});
		await seedAdminUser(account);
		await signInAdminViaUi(page, account);

		const checkInNav = page.locator('#checkInNav');
		await expect
			.poll(
				() =>
					checkInNav.evaluate(
						(element) =>
							!element.hasAttribute('disabled') &&
							element.getAttribute('aria-disabled') !== 'true',
					),
				{ timeout: 30000 },
			)
			.toBe(true);
		await checkInNav.click();
		await expect(page).toHaveURL(/\/admin\/checkin(?:\/scan)?$/);
		// Some desktop WebKit builds expose no media API. Manual entry must
		// still work after an unsuccessful camera start in that environment.
		const hasMediaApi = await page.evaluate(
			() => typeof navigator.mediaDevices?.getUserMedia === 'function',
		);
		if (browserName !== 'webkit') expect(hasMediaApi).toBe(true);
		await page.locator('#startCameraButton').click();
		if (hasMediaApi) {
			await expect(page.locator('html')).toHaveAttribute(
				'data-camera-permission-requested',
				'true',
			);
			await expect(
				page.getByText(
					'Allow camera access to scan, or enter the code manually.',
				),
			).toBeVisible();
		}
		const resolutions: unknown[] = [];
		page.on('request', (request) => {
			if (
				request.method() === 'POST' &&
				request.url().endsWith('/resolveRegistrationScan')
			)
				resolutions.push(request.postDataJSON());
		});
		await page.locator('#manualCheckInCodeButton').click();
		const alert = page.locator('shop-alert > dialog[open]').last();
		await expect(alert).toBeVisible();
		await expect(alert.locator('input')).toBeEditable();
		await alert
			.getByRole('button', { name: 'Cancel', exact: true })
			.click();
		await expect(alert).toHaveCount(0);
		expect(resolutions).toHaveLength(0);
		await expect
			.poll(() =>
				page.evaluate(
					() =>
						document.documentElement.scrollWidth <=
						window.innerWidth,
				),
			)
			.toBe(true);
	});
	test('CHECKIN-005 and BROWSER-ADMIN-002 decode a QR through the real camera scanner and complete check-in', async ({
		browserName,
		baseURL,
		seedAdminUser,
		seedPublicParams,
		seedRegistration,
		inspectRegistrationBoundary,
	}, testInfo) => {
		test.skip(
			browserName !== 'chromium',
			'Chromium supports file-backed simulated video input',
		);
		const account = defaultAdminAccount();
		await seedPublicParams({});
		await seedAdminUser(account);
		await seedRegistration({
			uid: 'camera-checkin-e2e',
			firstName: 'Camera',
			lastName: 'Family',
			emailAddress: 'camera-family@test.com',
			zipCode: '80202',
			code: cameraCode,
			dateTime: e2eDateTime(12, 15, 16),
		});
		const videoPath = testInfo.outputPath('synthetic-camera.y4m');
		await mkdir(dirname(videoPath), { recursive: true });
		await writeFile(videoPath, cameraVideo());
		let cameraBrowser: Browser | undefined;
		try {
			cameraBrowser = await chromium.launch({
				args: [
					'--use-fake-device-for-media-stream',
					'--use-fake-ui-for-media-stream',
					'--use-file-for-fake-video-capture=' + videoPath,
				],
			});
			const context = await cameraBrowser.newContext({
				...devices['Pixel 5'],
				baseURL,
				permissions: ['camera'],
				timezoneId: 'America/Denver',
			});
			const scanner = await context.newPage();
			await signInAdminViaUi(scanner, account);
			await scanner.goto('/admin/checkin/scan');
			await expect(scanner.locator('.camera-view video')).toHaveCount(0);
			const resolution = scanner.waitForRequest(
				(request) =>
					request.method() === 'POST' &&
					request.url().endsWith('/resolveRegistrationScan'),
			);
			await scanner.evaluate(() => {
				document.addEventListener('playing', event => {
					const video = event.target;
					if (!(video instanceof HTMLVideoElement) || !(video.srcObject instanceof MediaStream)) return;
					const [track] = video.srcObject.getVideoTracks();
					Object.defineProperty(window, 'checkInCamera', { value: track, configurable: true });
				}, true);
			});
			await scanner.locator('#startCameraButton').click();
			expect((await resolution).postDataJSON()).toMatchObject({
				data: { code: cameraCode, inputMethod: 'camera' },
			});
			await expect(scanner).toHaveURL(/\/admin\/checkin\/review$/, {
				timeout: 30000,
			});
			await expect(
				scanner.locator('.camera-view video'),
			).toHaveCount(0);
			await expect.poll(() => scanner.evaluate(() =>
				(window as Window & { checkInCamera?: MediaStreamTrack }).checkInCamera?.readyState,
			)).toBe('ended');
			await expect(
				scanner.getByText('Camera Family', { exact: true }),
			).toBeVisible();
			await expect(
				scanner.getByText('Review the registration details.'),
			).toBeVisible();
			await expect(
				scanner.getByText('Test Child', { exact: true }),
			).toBeVisible();
			await scanner.getByText('Yes, check in', { exact: true }).click();
			await expect(scanner).toHaveURL(/\/admin\/checkin\/confirmation$/);
			await expect(
				scanner.getByText('Give the shopper 1 coupon.'),
			).toBeVisible();
			const persisted = await inspectRegistrationBoundary(
				'camera-family@test.com',
			);
			expect(persisted).toMatchObject({
				checkinCount: 1,
				checkinChildCount: 1,
				registration: { hasCheckedIn: true },
				annualCheckin: { customerCount: 1, childCount: 1 },
			});
		} finally {
			await cameraBrowser?.close();
			await unlink(videoPath);
		}
	});
});
