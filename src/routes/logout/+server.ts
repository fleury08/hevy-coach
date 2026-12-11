// [AI ASSISTED CODE] Ends the browser session. The password itself only ever lives in .env.
import { redirect } from '@sveltejs/kit';
import { SESSION_COOKIE, requestIsSecure, sessionCookieOptions } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

export const prerender = false;

export const GET: RequestHandler = ({ cookies, request }) => {
	cookies.delete(SESSION_COOKIE, sessionCookieOptions(requestIsSecure(request)));
	redirect(303, '/login');
};

export const POST: RequestHandler = GET;
