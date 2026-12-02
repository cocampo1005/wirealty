/** @type {import('next').NextConfig} */
const nextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  env: {
    // Fallback for the footer copyright year in prerendered HTML.
    NEXT_PUBLIC_BUILD_YEAR: String(new Date().getFullYear()),
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    qualities: [70, 75, 85],
    // MLS photo hosts (MIAMI via Bridge). These images are rendered with
    // `unoptimized`, so they are served directly and never stored or altered here.
    remotePatterns: [
      { protocol: 'https', hostname: 'dvvjkgh94f2v6.cloudfront.net' },
      { protocol: 'https', hostname: 'cdn.rets.ly' },
    ],
  },
}

export default nextConfig
