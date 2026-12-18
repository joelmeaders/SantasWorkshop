import { vi } from 'vitest';

Object.defineProperty(navigator, 'mediaDevices', {
	configurable: true,
	value: {
		enumerateDevices: vi.fn().mockResolvedValue([]),
		getUserMedia: vi.fn().mockResolvedValue(new MediaStream()),
	},
});

vi.mock('firebase/analytics', () => ({ logEvent: vi.fn(), getAnalytics: vi.fn() }));

// Core services can be loaded through shared chunks before an individual spec runs.
// Register the Remote Config boundary here so no unit suite can use the live SDK.
vi.mock('firebase/remote-config', () => ({
	activate: vi.fn(),
	ensureInitialized: vi.fn(),
	fetchAndActivate: vi.fn(),
	getRemoteConfig: vi.fn(),
	getValue: vi.fn(),
	isSupported: vi.fn().mockResolvedValue(false),
	onConfigUpdate: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
	initializeAuth: vi.fn(),
	browserLocalPersistence: class {},
	browserSessionPersistence: class {},
	indexedDBLocalPersistence: class {},
	connectAuthEmulator: vi.fn(),
	EmailAuthProvider: { credential: vi.fn() },
	onAuthStateChanged: vi.fn(),
	reauthenticateWithCredential: vi.fn(),
	sendPasswordResetEmail: vi.fn(),
	signInWithEmailAndPassword: vi.fn(),
	updatePassword: vi.fn(),
}));

vi.mock('firebase/functions', () => ({
	httpsCallable: vi.fn(),
	getFunctions: vi.fn(),
	connectFunctionsEmulator: vi.fn(),
}));

vi.mock('firebase/storage', () => ({
	getStorage: vi.fn(),
	connectStorageEmulator: vi.fn(),
	getDownloadURL: vi.fn(),
	ref: vi.fn(),
}));

class Timestamp {
	private readonly date: Date;

	constructor(value: Date | number = new Date(), nanoseconds = 0) {
		this.date =
			value instanceof Date
				? new Date(value)
				: new Date(value * 1000 + nanoseconds / 1_000_000);
	}

	public static readonly fromDate = vi.fn(
		(date: Date): Timestamp => new Timestamp(date),
	);
	public static readonly now = vi.fn((): Timestamp => new Timestamp());
	public readonly toDate = vi.fn((): Date => new Date(this.date));
}

vi.mock('firebase/firestore', () => ({
	connectFirestoreEmulator: vi.fn(),
	getFirestore: vi.fn(),
	addDoc: vi.fn(),
	collection: vi.fn(),
	deleteDoc: vi.fn(),
	doc: vi.fn(),
	getDoc: vi.fn(),
	getDocFromServer: vi.fn(),
	getDocs: vi.fn(),
	limit: vi.fn(),
	onSnapshot: vi.fn(),
	orderBy: vi.fn(),
	query: vi.fn(),
	setDoc: vi.fn(),
	Timestamp,
	where: vi.fn(),
}));
