import { AlertController } from '@santashop/core/ui';
import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { adminMessage, createAdminAlert, presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { Injectable, inject, signal, OnDestroy } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, ignoreElements, map, Subject, Subscription, switchMap, throttleTime } from 'rxjs';
import { ScannerService } from './scanner.service';
import { StaffSession, isBlockedScan } from '../../../../shared/services/staff-session';
import type { ZXingScannerComponent } from '@zxing/ngx-scanner';
import { AnalyticsWrapper } from '@santashop/core/admin/firestore';
import {
	isRegistrationCode, type ResolveRegistrationScanRequest,
	type ResolveRegistrationScanResult,
} from '@santashop/models';
import { RegistrationScanService } from '../../../../shared/services/registration-scan.service';

@Injectable()
export class CheckInScan implements OnDestroy {
	private readonly language = inject(AdminLanguageService);
	public readonly camera = inject(ScannerService);
	private readonly registrationScan = inject(RegistrationScanService);
	private readonly checkinContext = inject(StaffSession);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly alertController = inject(AlertController);
	private readonly router = inject(Router);

	public readonly cameraEnabled = signal(false);
	private readonly errors = new Subject<Error>();
	private readonly scanResult = new Subject<ResolveRegistrationScanRequest>();
	private readonly active = new Subscription();

	constructor() {
		this.active.add(this.errors.pipe(
			throttleTime(5000),
			switchMap((error) => this.camera.onScanError(error)),
		).subscribe());
		this.active.add(this.scanResult.pipe(
			throttleTime(3000),
			map(request => ({ ...request, code: request.code.toUpperCase() })),
			switchMap((request) => from(this.registrationScan.resolve(request)).pipe(
				map((result) => ({ request, result })),
				catchError((error) => from(this.scanResolutionError(error)).pipe(ignoreElements())),
			)),
			switchMap(({ request, result }) => this.showResult(request, result)),
		).subscribe());
	}

	public ngOnDestroy(): void {
		this.active.unsubscribe();
		this.disableScanner();
	}

	private showResult(
		request: ResolveRegistrationScanRequest, result: ResolveRegistrationScanResult,
	): Promise<void | boolean> {
		if (!this.checkinContext.active()) return Promise.resolve();
		this.logDisposition(result);
		if (result.disposition === 'eligible') {
			this.checkinContext.setRegistration(result.registration, request.inputMethod);
			return this.router.navigate(['/admin/checkin/review']);
		}
		if (isBlockedScan(result)) {
			this.checkinContext.setBlockedScan(result, request.code);
			return this.router.navigate(['/admin/checkin/duplicate', result.registration.uid]);
		}
		return this.cannotFindRegistrationAlert(result.disposition === 'incomplete');
	}

	public disableScanner(): void {
		this.cameraEnabled.set(false);
	}

	public enterCodeManually(): void {
		if (this.active.closed) return;
		this.disableScanner();
		void this.invalidCodeAlert();
	}

	public enableCamera(): void {
		this.camera.setCurrentDevice(undefined);
		this.cameraEnabled.set(true);
	}

	public reportError(error: Error): void {
		this.errors.next(error);
	}

	public async initializeScanner(
		scanner: Pick<ZXingScannerComponent, 'askForPermission' | 'updateVideoInputDevices'>,
		cancelled: () => boolean,
	): Promise<void> {
		try {
			const permitted = await scanner.askForPermission();
			if (!permitted || cancelled()) return;
			const devices = await scanner.updateVideoInputDevices();
			if (cancelled()) return;
			this.camera.onCamerasFound(devices);
			this.camera.selectInitialDevice();
		} catch (error) {
			if (!cancelled()) this.errors.next(error as Error);
		}
	}

	private async invalidCodeAlert(): Promise<void> {
		let message = 'Manually type the code located below the QR image';
		const alertOkHandler = (value: Record<string, string>): boolean => {
			const code = (value[0] ?? '').trim();
			if (!isRegistrationCode(code)) {
				message =
					'Enter 8 letters or numbers, as shown below the QR image.';
				alert.message = this.language.text(message);
				return false;
			}
			this.scanResult.next({ code, inputMethod: 'manual' });
			return true;
		};

		const alert = await createAdminAlert(this.alertController, () => ({
			header: 'Enter registration code',
			message,
			buttons: [
				{
					text: 'Cancel',
					role: 'cancel',
					cssClass: 'cancel-button',
					handler: async (): Promise<boolean | undefined> =>
						(await this.alertController.getTop())?.dismiss(),
				},
				{
					text: 'OK',
					role: 'ok',
					handler: alertOkHandler,
				},
			],
			inputs: [
				{
					type: 'text',
					placeholder: 'Code (8 letters or numbers)',
					attributes: {
						minlength: 8,
						maxlength: 8,
					},
				},
			],
			backdropDismiss: true,
		}));
		await alert.present();
	}

	public submitCameraScan(code?: string): void {
		if (!code) return;
		this.scanResult.next({ code, inputMethod: 'camera' });
	}

	private logDisposition(result: ResolveRegistrationScanResult): void {
		this.analytics.logEventWithParams('admin_registration_scan', {
			disposition: result.disposition,
			time_category:
				result.disposition === 'duplicate-accidental'
					? 'within_5_minutes'
					: result.disposition === 'duplicate-risk'
						? 'over_5_minutes'
						: 'not_applicable',
		});
	}

	private async cannotFindRegistrationAlert(
		incomplete = false,
	): Promise<void> {
		await presentAdminAlert(this.alertController, () => ({
			header: incomplete ? 'Registration is incomplete' : 'Registration not found',
			message: incomplete
				? 'That registration is incomplete and cannot be checked in.'
				: 'That registration could not be found',
			buttons: [
				{ text: 'Ok' },
				{ text: 'Try Search', role: 'search', handler: (): Promise<boolean> => this.router.navigate(['admin/search']) },
			],
		}));
	}

	private async scanResolutionError(error: unknown): Promise<void> {
		if (!this.checkinContext.active()) return;
		await adminMessage(this.alertController, 'Unable to validate code',
			error instanceof Error ? error.message : 'Try the scan again or contact a DSCS member.');
	}
}
