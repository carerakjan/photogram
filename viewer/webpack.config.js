const path = require("path");

module.exports = {
  entry: "./src/index.jsx",
  output: {
    path: path.resolve(__dirname, "public/dist"),
    filename: "bundle.js",
    clean: true
  },
  mode: "development",
  devtool: "source-map",
  devServer: {
    static: "./public",
    hot: true,
    port: 3000
  },
  module: {
    rules: [
      {
        test: /\.jsx?$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
          options: {
              presets: [
                "@babel/preset-env",
                "@babel/preset-react"
              ]
            }
        }
     },
      {
        test: /\.css$/,
        use: ["style-loader", "css-loader"]
      }
    ]
  },
  resolve: {
    extensions: [".js", ".jsx"]
  }
};
