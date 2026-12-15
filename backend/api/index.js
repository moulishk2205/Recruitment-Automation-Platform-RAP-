// Vercel serverless entry: boots the compiled Nest app once per instance and
// hands every request to its Express adapter.
const { createApp } = require('../dist/apps/api/src/main');
let handler;
module.exports = async (req, res) => {
  if (!handler) handler = createApp().then((app) => app.getHttpAdapter().getInstance());
  (await handler)(req, res);
};
