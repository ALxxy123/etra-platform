// These tests instantiate services directly, so decorator metadata is unnecessary.
export default {
  test: {
    environment: "node",
    include: [
      "apps/api/src/modules/network-labs/network-live.spec.ts",
      "apps/web/prototype/nav/adminNavigation.spec.ts",
      "apps/api/src/config/env.validation.spec.ts",
      "apps/web/prototype/dashboard-contracts.spec.ts",
    ],
    fileParallelism: false,
  },
  esbuild: {
    tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
  },
};
