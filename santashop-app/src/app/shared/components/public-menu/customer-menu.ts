import { PopoverController, ModalController } from '@santashop/core/ui';
import { CustomerLanguageService } from '../../../core/services/customer-language.service';
import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core/customer';
import { HelpPage } from '../../../features/pre-registration/help/help.page';

@Injectable()
export class CustomerMenu {
	private readonly authService = inject(AuthService);
	private readonly router = inject(Router);
	private readonly popoverController = inject(PopoverController);
	private readonly modalController = inject(ModalController);
	private readonly language = inject(CustomerLanguageService);

	public readonly isLoggedIn = this.authService.currentUser;

	public async closeMenu(): Promise<void> {
		await this.popoverController.dismiss();
	}

	public async home(): Promise<void> {
		await this.router.navigate(['/']);
		await this.closeMenu();
	}

	public async profile(): Promise<void> {
		await this.router.navigate(['/pre-registration/profile']);
		await this.closeMenu();
	}

	public async signIn(): Promise<void> {
		await this.router.navigate(['/'], { queryParams: { mode: 'sign-in' } });
		await this.closeMenu();
	}

	public async help(): Promise<void> {
		await this.closeMenu();
		const modal = await this.modalController.create({
			component: HelpPage,
			cssClass: 'help-sheet',
		});
		await modal.present();
	}

	public async logout(): Promise<void> {
		await this.closeMenu();
		await this.authService.logout();
	}

	public async setLanguage(value: 'en' | 'es'): Promise<void> {
		await this.language.setLanguage(value);
		await this.closeMenu();
	}
}
