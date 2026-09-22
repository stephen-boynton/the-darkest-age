import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**'] },
  ...tseslint.configs.recommended,
  { files: ['src/**/*.ts'], rules: {
    'no-restricted-globals': ['error', { name: 'Date', message: 'Rules and Session must be deterministic.' }],
    'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use the battle RNG.' }]
  } }
);
