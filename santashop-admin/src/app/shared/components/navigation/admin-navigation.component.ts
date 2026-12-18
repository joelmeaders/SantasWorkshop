import { inject, ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { StaffNavigation } from './staff-navigation';

@Component({
	selector: 'admin-navigation',
	imports: [RouterLink, RouterLinkActive, AdminTextPipe],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<nav [attr.aria-label]="'Main navigation' | adminText">
			<a class="brand" routerLink="/admin/landing">
				{{ 'Santa Shop' | adminText }}
				<span>{{ 'Staff workspace' | adminText }}</span></a
			>
			@for (section of navigation.sidebar(); track section.title) {
				@if (section.title) { <p>{{ section.title | adminText }}</p> }
				@for (link of section.links; track link.path) {
					@let disabled = link.enabled?.() === false;
					<a [routerLink]="disabled ? null : '/admin/' + link.path"
						[attr.aria-disabled]="link.enabled ? disabled : null"
						routerLinkActive="selected"
						[ariaCurrentWhenActive]="link.ariaCurrent">
						{{ link.label | adminText }}
					</a>
				}
			}
		</nav>
		<div class="account-actions">
			<button type="button" (click)="navigation.signOut()">
				{{ 'Log out' | adminText }}
			</button>
		</div>
	`,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			height: 100%;
			background: var(--admin-surface);
			border-right: 1px solid var(--admin-border);
		}
		nav {
			flex: 1;
			min-height: 0;
			overflow-y: auto;
			padding: 24px 16px;
		}
		.account-actions {
			padding: 8px 16px;
			border-top: 1px solid var(--admin-border);
		}
		button {
			width: 100%;
			min-height: 44px;
			padding: 12px;
			color: var(--shop-text-color);
			background: transparent;
			border-radius: 10px;
			text-align: start;
			font-size: 0.875rem;
			font-weight: 600;
		}
		button:hover,
		button:focus-visible {
			background: var(--admin-accent-soft);
		}
		a {
			display: block;
			min-height: 44px;
			padding: 12px;
			color: var(--shop-text-color);
			text-decoration: none;
			border-radius: 10px;
			font-size: 0.875rem;
			line-height: 1.4;
		}
		a.selected {
			color: var(--admin-accent);
			background: var(--admin-accent-soft);
			font-weight: 700;
		}
		a[aria-disabled='true'] {
			color: var(--admin-muted);
			cursor: not-allowed;
		}
		.brand {
			font-size: 1.35rem;
			font-weight: 750;
			margin-bottom: 24px;
		}
		.brand span {
			display: block;
			font-size: 0.75rem;
			color: var(--admin-muted);
			font-weight: 400;
			margin-top: 4px;
		}
		p {
			color: var(--admin-muted);
			font-size: 0.7rem;
			font-weight: 700;
			margin: 24px 12px 6px;
		}
	`,
})
export class AdminNavigationComponent {
	protected readonly navigation = inject(StaffNavigation);
}
