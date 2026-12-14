import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LegalModal, legalModalImports } from '../legal-modal';

@Component({
	selector: 'app-terms-of-service-modal',
	templateUrl: '../legal-modal.html',
	styleUrl: '../legal-modal.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: legalModalImports,
})
export class TermsOfServiceModalComponent extends LegalModal {
	protected readonly privacy = false;
}
