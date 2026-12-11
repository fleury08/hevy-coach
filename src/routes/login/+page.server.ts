// [AI ASSISTED CODE] Password gate: one shared secret from APP_PASSWORD, no accounts.
// The sign-in itself lives in POST /api/login — see that file for why it isn't a form action.
import { redirect } from '@sveltejs/kit';
import { authEnabled, clientIp, lockedOut, safeNext } from '#lib/server/auth.js';
import type { PageServerLoad } from './$types.js';

export const prerender = false;

export const load: PageServerLoad = ({ request, url }) => {
	// Nothing to gate when APP_PASSWORD is unset.
	if (!authEnabled()) redirect(303, '/');
	return {
		next: safeNext(url.searchParams.get('next')),
		retryAfter: lockedOut(clientIp(request))
	};
};
