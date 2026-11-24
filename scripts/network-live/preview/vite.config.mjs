import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../../apps/web/package.json", import.meta.url),
);
export default {
  publicDir: new URL("../../../apps/web/public", import.meta.url).pathname,
  resolve: {
    alias: [
      { find: /^react$/, replacement: require.resolve("react") },
      {
        find: "react/jsx-runtime",
        replacement: require.resolve("react/jsx-runtime"),
      },
      {
        find: "react/jsx-dev-runtime",
        replacement: require.resolve("react/jsx-dev-runtime"),
      },
      {
        find: "react-dom/client",
        replacement: require.resolve("react-dom/client"),
      },
      {
        find: "react-router-dom",
        replacement: require.resolve("react-router-dom"),
      },
    ],
  },
  server: { host: "127.0.0.1", port: 5317, strictPort: true },
  define: { "process.env.NEXT_PUBLIC_API_URL": JSON.stringify("/api") },
  esbuild: { jsx: "automatic" },
};
