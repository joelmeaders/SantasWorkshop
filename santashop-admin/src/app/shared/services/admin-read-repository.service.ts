import type { IFireRepoCollection } from '@santashop/core/admin/firestore';

export type AdminReadCollection<T> = Pick<IFireRepoCollection<T>, 'read' | 'readMany'>;

/** Read-only access for staff lookups and reports. */
export abstract class AdminReadRepository {
	public abstract collection<T>(path: string): AdminReadCollection<T>;
}
