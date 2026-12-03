/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@shms/design-tokens", "@shms/i18n"],
  images: {
    domains: ["images.unsplash.com"],
  },
};

module.exports = nextConfig;

