(() => {
	try {
		const stored = localStorage.getItem('proofline-theme');
		const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
		const useDark = stored === 'dark' || (stored !== 'light' && prefersDark);
		document.documentElement.classList.toggle('dark', useDark);
	} catch {
		// Ignore storage restrictions
	}
})();
