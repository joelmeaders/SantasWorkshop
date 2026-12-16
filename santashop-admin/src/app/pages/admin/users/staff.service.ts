import { Injectable, inject } from '@angular/core';
import { orderBy } from 'firebase/firestore/lite';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';
import {
	COLLECTION_SCHEMA, type CreateStaffUser, type DeleteStaffUser, type StaffAccount, type UpdateStaffUser,
} from '@santashop/models';
import { BehaviorSubject, filter, map, shareReplay } from 'rxjs';
import { readOn } from '../../../shared/helpers/refreshable-read';
import { AdminReadRepository } from '../../../shared/services/admin-read-repository.service';

@Injectable({ providedIn: 'root' })
export class StaffService {
	private readonly functions = inject(FunctionsWrapper);
	private readonly staff = inject(AdminReadRepository).collection<StaffAccount>(COLLECTION_SCHEMA.staff);
	private readonly refreshTrigger = new BehaviorSubject<void>(undefined);

	public readonly state$ = readOn(this.refreshTrigger, () =>
		this.staff.readMany([orderBy('displayName', 'asc')], 'uid'),
	).pipe(
		map(({ status, data }) => ({ status, accounts: data ?? [] })),
		shareReplay({ bufferSize: 1, refCount: true }),
	);

	// Keep the last good roster visible during a refresh or a failed read.
	public readonly staffAccounts$ = this.state$.pipe(
		filter((state) => state.status === 'ready'),
		map((state) => state.accounts),
	);

	public refresh(): void {
		this.refreshTrigger.next();
	}

	private async change<Input, Output>(name: string, input: Input): Promise<Output> {
		const result = await this.functions.callableWrapper<Input, Output>(name)(input);
		this.refresh();
		return result.data;
	}

	public createStaffUser(data: CreateStaffUser): Promise<string> {
		return this.change<CreateStaffUser, string>('callableCreateStaffUser', data);
	}

	public updateStaffUser(data: UpdateStaffUser): Promise<void> {
		return this.change<UpdateStaffUser, void>('callableUpdateStaffUser', data);
	}

	public deleteStaffUser(uid: string): Promise<void> {
		return this.change<DeleteStaffUser, void>('callableDeleteStaffUser', { uid });
	}
}
