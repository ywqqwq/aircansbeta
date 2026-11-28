import { handleRequest } from '../../server/letters.mjs';
import { handleVoice } from '../../server/voice.mjs';
export const onRequest = ({ request, env }) => new URL(request.url).pathname.startsWith('/api/voice/') ? handleVoice(request,env) : handleRequest(request,env);
