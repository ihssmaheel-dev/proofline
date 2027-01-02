const CACHE_NAME = 'proofline-shell-v1';
const STATIC_ASSETS = [
	'/offline.html',
	'/theme-init.js',
	'/manifest.webmanifest',
	'/icons/icon.svg',
	'/icons/icon-192.png',
	'/icons/icon-512.png',
	'/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(STATIC_ASSETS))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
			)
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;

	const url = new URL(req.url);
	if (url.origin !== self.location.origin) return;

	// Never cache private API payloads, MCP, auth routes, or SvelteKit data endpoints
	if (
		url.pathname.startsWith('/api/') ||
		url.pathname.startsWith('/mcp') ||
		url.pathname.startsWith('/login') ||
		url.pathname.startsWith('/logout') ||
		url.pathname.endsWith('__data.json')
	) {
		return;
	}

	// Immutable build assets, icons, fonts, and manifest: cache-first
	if (
		url.pathname.startsWith('/_app/immutable/') ||
		url.pathname.startsWith('/icons/') ||
		url.pathname === '/manifest.webmanifest'
	) {
		event.respondWith(
			caches.match(req).then((cached) => {
				if (cached) return cached;
				return fetch(req).then((res) => {
					if (res.ok) {
						const copy = res.clone();
						void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
					}
					return res;
				});
			})
		);
		return;
	}

	// Navigations: network-first, fall back only to unauthenticated offline page
	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req).catch(async () => {
				const fallback = await caches.match('/offline.html');
				return fallback ?? new Response('Offline', { status: 503 });
			})
		);
	}
});
