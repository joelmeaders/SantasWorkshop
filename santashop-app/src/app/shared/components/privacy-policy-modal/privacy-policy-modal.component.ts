import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LegalModal, legalModalImports } from '../legal-modal';

@Component({
	selector: 'app-privacy-policy-modal',
	templateUrl: '../legal-modal.html',
	styleUrl: '../legal-modal.scss',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: legalModalImports,
})
export class PrivacyPolicyModalComponent extends LegalModal {
	protected readonly privacy = true;
}
