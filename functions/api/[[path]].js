import { handleRequest } from '../../server/letters.mjs';
export const onRequest = ({ request, env }) => handleRequest(request, env);
