import serverless from 'serverless-http';
import path from 'node:path';
import { createApp } from '../../server/index.js';

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    const dbPath = path.resolve('/tmp', 'superdrycleaners.sqlite');
    const { app } = createApp(dbPath);
    const wrapped = serverless(app);
    cachedHandler = async (event, context) => {
      if (event.path && event.path.startsWith('/.netlify/functions/api')) {
        event.path = '/api' + event.path.slice('/.netlify/functions/api'.length);
      }
      return wrapped(event, context);
    };
  }
  return cachedHandler;
}

export const handler = async (event, context) => {
  const fn = getHandler();
  return fn(event, context);
};
