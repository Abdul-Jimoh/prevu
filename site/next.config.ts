import type { NextConfig } from "next";

// A static site: every live number is read from Base Sepolia in the browser, so it can be hosted anywhere.
const config: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
};
export default config;
