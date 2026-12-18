import { CheckInScan } from './check-in-scan';
import { SelectDirective, OptionDirective } from '@santashop/core/ui/staff';
import { AdminTextPipe } from '../../../../shared/preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, effect, inject, viewChild } from '@angular/core';
import { ScannerService } from './scanner.service';
import { ZXingScannerComponent, ZXingScannerModule } from '@zxing/ngx-scanner';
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
		ZXingScannerModule,
		SelectDirective,
		OptionDirective,
	],
})
export class ScanPage {
	protected readonly scan = inject(CheckInScan);
	private readonly scanner = viewChild<ZXingScannerComponent>('scanner');

	constructor() {
		effect(onCleanup => {
			const scanner = this.scanner();
			if (!scanner || !this.scan.cameraEnabled()) return;
			let cancelled = false;
			onCleanup(() => {
				cancelled = true;
				scanner.scanStop();
				scanner.enable = false;
				scanner.device = undefined;
			});
			void this.scan.initializeScanner(scanner, () => cancelled);
		});
	}
}
