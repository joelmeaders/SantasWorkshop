export interface CheckInAggregatedStats {
	lastUpdated: Date;
	dateTimeCount: CheckInDateTimeCount[];
}

export interface CheckInDateTimeCount {
	/** Local calendar date for new buckets. Missing legacy values are December. */
	dateKey?: string;
	date: number;
	hour: number;
	customerCount: number;
	childCount: number;
	pregisteredCount: number;
	modifiedCount: number;
}

/** Aggregate-only, current-season check-ins and their saved appointments. */
export interface CheckInTimingReport {
	paired: number;
	walkIns: number;
	unpaired: number;
	/** Over 30 early, over 5 to 30 early, within 5, over 5 to 30 late, over 30 late. */
	buckets: number[];
	days: {
		date: string;
		paired: number;
		early: number;
		onTime: number;
		late: number;
		meanMinutes: number;
	}[];
}

export interface CheckInTimingSnapshot extends CheckInTimingReport {
	/** ISO timestamp of the last successful overnight calculation. */
	calculatedAt: string;
}
