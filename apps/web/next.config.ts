import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@fifth-pillar/shared'],
  eslint: {
    // Linting runs as a separate workspace task (pnpm lint), not inside builds.
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
