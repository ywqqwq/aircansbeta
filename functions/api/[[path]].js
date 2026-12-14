import { handleRequest } from '../../server/letters.mjs';
import { handleVoice } from '../../server/voice.mjs';
import { handleFan } from '../../server/fans.mjs';

export const onRequest = ({request,env}) => {
  const path = new URL(request.url).pathname;
  if (path.startsWith('/api/fan/')) return handleFan(request,env);
  if (path.startsWith('/api/voice/')) return handleVoice(request,env);
  return handleRequest(request,env);
};
