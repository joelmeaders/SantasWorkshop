import { Injectable, inject } from '@angular/core';
import type { CanActivate, CanActivateChild } from '@angular/router';
import { map, type Observable } from 'rxjs';
import { CheckinService } from '../services/checkin.service';

@Injectable({ providedIn: 'root' })
export class CheckedInGuard implements CanActivate, CanActivateChild {
	private readonly allowed = inject(CheckinService).hasCheckIn$.pipe(map((checked) => !checked));
	public readonly canActivate: (...args: Parameters<CanActivate['canActivate']>) => Observable<boolean> =
		() => this.allowed;
	public readonly canActivateChild = this.canActivate;
}
