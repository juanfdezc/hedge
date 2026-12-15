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
  // Cabeceras de seguridad (docs/plataforma.md §14). El micro, solo para esta web (el dictado); la cámara y la
  // ubicación, para nadie. La web no se mete dentro de otra (el enlace compartido tampoco).
  poweredByHeader: false,
  async headers() {
    const cspBase = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; object-src 'self'; base-uri 'self'; form-action 'self'";
    const comunes = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=(), payment=()' },
      // Solo cuenta por https (en local, el navegador la ignora).
      { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
    ];
    return [
      {
        source: '/:ruta*',
        headers: [
          ...comunes,
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: `${cspBase}; frame-ancestors 'none'` },
        ],
      },
      // El visor de originales de la gestora incrusta el PDF en un iframe del mismo origen (VisorFuente.tsx).
      {
        source: '/api/documento',
        headers: [
          ...comunes,
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: `${cspBase}; frame-ancestors 'self'` },
        ],
      },
    ];
  },
};

export default config;
