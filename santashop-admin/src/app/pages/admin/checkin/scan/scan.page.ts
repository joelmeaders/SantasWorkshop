import { AdminLanguageService } from '../../../../shared/preferences/admin-language.service';
import { adminMessage, createAdminAlert, presentAdminAlert } from '../../../../shared/preferences/admin-overlays';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import {
	AlertController, IonContent, IonButton, IonItem, IonIcon, IonSelect, IonSelectOption,
} from '@ionic/angular/standalone';
import {
	catchError, from, ignoreElements, map, Observable, of, Subject, Subscription, switchMap, throttleTime,
} from 'rxjs';
import { ScannerService } from './scanner.service';
import { CheckInContextService, isBlockedScan } from '../../../../shared/services/check-in-context.service';
import { ZXingScannerComponent, ZXingScannerModule } from '@zxing/ngx-scanner';
import { AnalyticsWrapper, filterNil } from '@santashop/core/admin/firestore';
import { HeaderComponent } from '../../../../shared/components/header/header.component';
import { addIcons } from 'ionicons';
import { camera } from 'ionicons/icons';
import {
	isRegistrationCode, type ResolveRegistrationScanRequest,
	type ResolveRegistrationScanResult,
} from '@santashop/models';
import { RegistrationScanService } from '../../../../shared/services/registration-scan.service';

@Component({
	selector: 'admin-scan',
	templateUrl: './scan.page.html',
	styleUrls: ['./scan.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [ScannerService],
	imports: [
		AdminTextPipe,
		HeaderComponent,
		ZXingScannerModule,
		IonContent,
		IonButton,
		IonItem,
		IonIcon,
		IonSelect,
		IonSelectOption,
	],
})
export class ScanPage {
	private readonly language = inject(AdminLanguageService);
	private readonly scannerService = inject(ScannerService);
	private readonly registrationScan = inject(RegistrationScanService);
	private readonly checkinContext = inject(CheckInContextService);
	private readonly analytics = inject(AnalyticsWrapper);
	private readonly alertController = inject(AlertController);
	private readonly router = inject(Router);

	public readonly cameraEnabled = signal(false);
	public readonly deviceId = toSignal(this.scannerService.$deviceId, { initialValue: '' });
	public readonly availableDevices = toSignal(this.scannerService.$availableDevices);
	public readonly formatsEnabled = this.scannerService.formatsEnabled;
	public readonly deviceToUse = toSignal(this.scannerService.$deviceToUse);
	public readonly hasPermissions = toSignal(this.scannerService.$hasPermissions, { initialValue: false });
	public readonly scanError = new Subject<Error>();
	private readonly scanResult = new Subject<ResolveRegistrationScanRequest>();
	private readonly scanner = viewChild<ZXingScannerComponent>('scanner');
	private active?: Subscription;

	constructor() {
		addIcons({ camera });
		inject(DestroyRef).onDestroy(() => this.active?.unsubscribe());
		effect((onCleanup) => {
			const scanner = this.scanner();
			if (!scanner || !this.cameraEnabled()) return;
			let cancelled = false;
			onCleanup(() => { cancelled = true; });
			void this.initializeScanner(scanner, () => cancelled);
		});
	}

	public ionViewWillEnter(): void {
		// Opening this page must never ask for camera permission. Manual entry works independently.
		this.cameraEnabled.set(false);
		this.active?.unsubscribe();
		this.active = new Subscription();
		this.active.add(this.scanError.pipe(
			throttleTime(5000),
			switchMap((error) => this.scannerService.onScanError(error)),
		).subscribe());
		this.active.add(this.scanResult.pipe(
			throttleTime(3000),
			switchMap((request) => this.badCodeFilter(request)),
			filterNil(),
			switchMap((request) => from(this.registrationScan.resolve(request)).pipe(
				map((result) => ({ request, result })),
				catchError((error) => from(this.scanResolutionError(error)).pipe(ignoreElements())),
			)),
			switchMap(({ request, result }) => this.showResult(request, result)),
		).subscribe());
	}

	public ionViewWillLeave(): void {
		this.active?.unsubscribe();
		this.active = undefined;
		this.disableScanner();
	}

	private showResult(
		request: ResolveRegistrationScanRequest, result: ResolveRegistrationScanResult,
	): Promise<void | boolean> {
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
		const scanner = this.scanner();
		if (scanner) {
			scanner.scanStop();
			scanner.enable = false;
			scanner.device = undefined;
		}
		this.cameraEnabled.set(false);
	}

	public onCamerasFound(devices: MediaDeviceInfo[]): void {
		this.scannerService.onCamerasFound(devices);
	}

	public onDeviceSelectChange($event: { detail?: { value?: string } }): void {
		this.scannerService.onDeviceSelectChange($event);
	}

	public onDeviceChange(device: MediaDeviceInfo): void {
		this.scannerService.onDeviceChange(device);
	}

	public onHasPermission(value: boolean): void {
		this.scannerService.onHasPermission(value);
	}

	public badCodeFilter(
		request?: ResolveRegistrationScanRequest,
	): Observable<ResolveRegistrationScanRequest | undefined> {
		if (!request) return of(undefined);
		return of({ ...request, code: request.code.toUpperCase() });
	}

	public enterCodeManually(): void {
		if (!this.active) return;
		this.disableScanner();
		void this.invalidCodeAlert();
	}

	public enableCamera(): void {
		this.scannerService.setCurrentDevice(undefined);
		this.cameraEnabled.set(true);
	}

	private async initializeScanner(
		scanner: ZXingScannerComponent,
		cancelled: () => boolean,
	): Promise<void> {
		try {
			const permitted = await scanner.askForPermission();
			if (!permitted || cancelled()) return;
			const devices = await scanner.updateVideoInputDevices();
			if (cancelled()) return;
			this.scannerService.onCamerasFound(devices);
			this.scannerService.selectInitialDevice();
		} catch (error) {
			if (!cancelled()) this.scanError.next(error as Error);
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

	protected submitCameraScan(code: string): void {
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
		await adminMessage(this.alertController, 'Unable to validate code',
			error instanceof Error ? error.message : 'Try the scan again or contact a DSCS member.');
	}
}
