import type { NextConfig } from 'next';

const config: NextConfig = {
  // El núcleo (motor, herramientas, agente, MCP) es el paquete "faro" de la raíz, en TypeScript sin compilar.
  transpilePackages: ['faro'],
  serverExternalPackages: ['exceljs', 'unpdf', 'pdfkit'],
  // Las reglas para agentes están en el AGENTS.md de la raíz: que Next no genere otro aquí.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Sin el indicador de desarrollo de Next: tapa el clip del chat en el móvil y sale en las capturas.
  devIndicators: false,
  // Dos instancias de desarrollo a la vez (para probar la web sin estado) necesitan cada una su carpeta.
  ...(process.env.FARO_NEXT_DIR ? { distDir: process.env.FARO_NEXT_DIR } : {}),
};

export default config;
