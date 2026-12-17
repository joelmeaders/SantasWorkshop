import { signal } from '@angular/core';
import { ModalController, PopoverController } from '@santashop/core/ui';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from '@santashop/core/customer';
import { expect, it, vi } from 'vitest';
import { CustomerLanguageService } from '../../../core/services/customer-language.service';
import { PublicMenuComponent } from './public-menu.component';

it('routes account actions, opens help, and delegates language changes before closing the menu', async () => {
	const navigate = vi.fn();
	const logout = vi.fn();
	const setLanguage = vi.fn();
	const dismiss = vi.fn();
	const present = vi.fn();
	TestBed.configureTestingModule({
		providers: [
			PublicMenuComponent,
			{ provide: AuthService, useValue: { currentUser: signal(null), logout } },
			{ provide: CustomerLanguageService, useValue: { setLanguage } },
			{ provide: PopoverController, useValue: { dismiss } },
			{
				provide: ModalController,
				useValue: { create: vi.fn().mockResolvedValue({ present }) },
			},
			{ provide: Router, useValue: { navigate } },
		],
	});
	const menu = TestBed.inject(PublicMenuComponent);
	await menu.home();
	await menu.profile();
	await menu.signIn();
	await menu.help();
	await menu.setLanguage('es');
	await menu.logout();
	expect(navigate.mock.calls).toEqual([
		[['/']],
		[['/pre-registration/profile']],
		[['/'], { queryParams: { mode: 'sign-in' } }],
	]);
	expect(present).toHaveBeenCalledOnce();
	expect(setLanguage).toHaveBeenCalledWith('es');
	expect(dismiss).toHaveBeenCalledTimes(6);
	expect(logout).toHaveBeenCalledOnce();
});
