import { Injectable, inject } from '@angular/core';
import {
	COLLECTION_SCHEMA, type CheckIn, type RegistrationScanAttempt, type RegistrationScanRiskSummary,
} from '@santashop/models';
import { limit, orderBy, where } from 'firebase/firestore/lite';
import { map, type Observable } from 'rxjs';
import { scanDate } from '../helpers/scan-date';
import { AdminReadRepository } from './admin-read-repository.service';

function requiredDate(value: Date): Date {
	const date = scanDate(value);
	if (!date) throw new TypeError('Missing scan date');
	return date;
}

@Injectable({ providedIn: 'root' })
export class ScanRiskService {
	private readonly repo = inject(AdminReadRepository);

	public summaries(programYear: number, pageSize: number): Observable<RegistrationScanRiskSummary[]> {
		return this.repo.collection<RegistrationScanRiskSummary>(COLLECTION_SCHEMA.registrationScanRiskSummaries)
			.readMany([where('programYear', '==', programYear), orderBy('latestRiskOn', 'desc'), limit(pageSize)], 'id')
			.pipe(map((rows) => rows.map((row) => ({
				...row,
				firstRiskOn: requiredDate(row.firstRiskOn),
				latestRiskOn: requiredDate(row.latestRiskOn),
				...(row.originalCheckInOn && { originalCheckInOn: requiredDate(row.originalCheckInOn) }),
			}))));
	}

	public attempts(programYear: number, customerId: string): Observable<RegistrationScanAttempt[]> {
		return this.repo.collection<RegistrationScanAttempt>(COLLECTION_SCHEMA.registrationScanAttempts)
			.readMany([
				where('customerId', '==', customerId), where('programYear', '==', programYear),
				orderBy('scannedOn', 'desc'), limit(100),
			], 'id')
			.pipe(map((rows) => rows.map((row) => ({
				...row, scannedOn: requiredDate(row.scannedOn), priorEventOn: requiredDate(row.priorEventOn),
			}))));
	}

	public checkIn(customerId: string): Observable<CheckIn | undefined> {
		return this.repo.collection<CheckIn>(COLLECTION_SCHEMA.checkins).read(customerId)
			.pipe(map((record) => record?.checkInDateTime
				? { ...record, checkInDateTime: requiredDate(record.checkInDateTime) }
				: record));
	}
}
