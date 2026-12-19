import { CheckInScan } from './check-in-scan';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { ScannerService } from './scanner.service';
import { HeaderComponent } from '../../../../shared/components/header/header.component';

@Component({
	selector: 'admin-scan',
	templateUrl: './scan.page.html',
	styleUrls: ['./scan.page.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [CheckInScan, ScannerService],
	imports: [
		AdminTextPipe,
		HeaderComponent,
		SelectDirective,
		OptionDirective,
	],
})
export class ScanPage {
	protected readonly scan = inject(CheckInScan);
	private readonly preview = viewChild<ElementRef<HTMLVideoElement>>('preview');

	constructor() {
		effect(onCleanup => {
			const video = this.preview()?.nativeElement;
			if (!video || !this.scan.cameraEnabled()) return;
			onCleanup(() => this.scan.camera.stop());
			void this.scan.camera.start(video, {
				onScan: ({ text }): void => this.scan.submitCameraScan(text),
				onError: (error): void => this.scan.reportError(error),
			});
		});
	}
}
