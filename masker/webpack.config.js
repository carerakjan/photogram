const path = require("path");

// Dev: `npm start` serves the UI on :3001 and forwards /api to the mask server (photogram.ps1 masks, :8765).
// Prod: `npm run build` -> public/dist/bundle.js, served by the mask server itself on :8765.
const API = process.env.MASK_API || "http://localhost:8765";

module.exports = {
  entry: "./src/index.jsx",
  output: {
    path: path.resolve(__dirname, "public/dist"),
    filename: "bundle.js",
    publicPath: "/dist/",
    clean: true
  },
  mode: "development",
  devtool: "source-map",
  devServer: {
    static: "./public",
    hot: true,
    port: 3001,
    proxy: [{ context: ["/api"], target: API }]
  },
  performance: { hints: false },
  module: {
    rules: [
      {
        test: /\.jsx?$/,
        exclude: /node_modules/,
        use: { loader: "babel-loader", options: { presets: ["@babel/preset-env", "@babel/preset-react"] } }
      },
      { test: /\.css$/, use: ["style-loader", "css-loader"] },
      // MANUAL.md is shown in the Help window as text.
      { test: /\.md$/, type: "asset/source" }
    ]
  },
  resolve: { extensions: [".js", ".jsx"] }
};
