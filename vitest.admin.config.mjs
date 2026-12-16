import { mergeConfig, defineConfig } from 'vitest/config';
import base from './vitest.config.mjs';

export default mergeConfig(
	base,
	defineConfig({
		// Focused browser suites can load the service worker before Vite discovers its RxJS imports.
		optimizeDeps: { include: ['rxjs/operators'] },
		test: {
			setupFiles: ['./santashop-admin/src/test-preferences.setup.ts'],
		},
	}),
);
