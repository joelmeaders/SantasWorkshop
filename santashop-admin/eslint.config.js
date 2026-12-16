// @ts-check
module.exports = [
	...require('../eslint.config.angular.js')('admin'),
	{
		files: ['src/test-helpers.ts', '**/*.spec.ts'],
		rules: {
			'@typescript-eslint/explicit-function-return-type': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
		},
	},
];
