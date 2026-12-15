import { defineConfig } from 'vitest/config';

// Varios ficheros de test leen el PDF del reto (61 páginas) a la vez: con todos los núcleos ocupados tarda.
// El límite es para detectar un cuelgue, no para medir velocidad.
export default defineConfig({
  test: {
    testTimeout: 60_000,
    hookTimeout: 60_000,
    exclude: ['**/node_modules/**', 'apps/**', '.claude/**', '.worktrees/**'],
  },
});
