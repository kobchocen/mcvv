import buildInfo from "@/lib/build-info.json";

export type BuildInfo = { version: string; buildNumber: string; revision: string };

/**
 * Effective build identity. build-info.json may be rewritten at image build time;
 * BUILD_NUMBER / APP_REVISION env vars (if set) take precedence.
 */
export function getBuildInfo(): BuildInfo {
  return {
    ...buildInfo,
    ...(process.env.BUILD_NUMBER ? { buildNumber: process.env.BUILD_NUMBER } : {}),
    ...(process.env.APP_REVISION ? { revision: process.env.APP_REVISION } : {}),
  };
}

/**
 * Identity baked into the running JS bundle (and the server module).
 * Prefer this on live screens: it matches the code that is actually executing,
 * even when the HTML document was cached from an earlier deploy.
 * Unlike getBuildInfo(), it never applies BUILD_NUMBER / APP_REVISION overrides.
 */
export function getBundledBuildInfo(): BuildInfo {
  return buildInfo;
}
