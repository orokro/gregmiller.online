// Vite config for the standalone city demo (npm run city)
import { defineConfig } from 'vite';

export default defineConfig({
	server: { host: true, port: 5190 },
	build: { target: 'es2022' },
	esbuild: { target: 'es2022' },
	optimizeDeps: { esbuildOptions: { target: 'es2022' } },
});
