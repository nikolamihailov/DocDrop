// Entry point. The app itself is assembled in app.ts.
//
// Locally we start a normal long-running server. On Vercel (which sets VERCEL=1) the app
// runs as a serverless function: Vercel imports the exported app and calls it once per
// request, so we must not listen on a port ourselves.
import { app } from './app.js';

const PORT = Number(process.env.PORT) || 3001;

if (!process.env.VERCEL) {
  // Express 5 passes startup errors (e.g. "port already in use") to this callback:
  // without the check, it would print "server on…" and then quietly exit.
  app.listen(PORT, (err) => {
    if (err) {
      console.error(`Could not start on port ${PORT}: ${err.message}`);
      process.exit(1);
    }
    console.log(`DocDrop server on http://localhost:${PORT} (model: ${process.env.LLM_MODEL ?? 'NOT SET'})`);
  });
}

export default app;
