import { Injectable, inject } from '@angular/core';
import type { CanActivate, CanActivateChild } from '@angular/router';
import { CheckinService } from '../services/checkin.service';

@Injectable({ providedIn: 'root' })
export class CheckedInGuard implements CanActivate, CanActivateChild {
	private readonly checkedIn = inject(CheckinService).hasCheckIn;
	public canActivate(): boolean {
		return !this.checkedIn();
	}
	public readonly canActivateChild = this.canActivate;
}
