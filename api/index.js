// Vercel Serverless Function entrypoint wrapping the single-source-of-truth Express app.
// Requires Vercel Project Root Directory to be set to the repository root (see DEPLOYMENT.md).
const app = require('../server.js');

module.exports = app;
