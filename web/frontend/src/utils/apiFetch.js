// Each address reaches the same API. Only GitHub Pages uses this pool.
export function createApiFetch(origins, transport = fetch) {
    const available = [];
    let cursor = 0;
    let pending;

    function discover() {
        if (!pending) {
            const checks = origins.map(async origin => {
                const response = await transport(origin + '/api/health', {
                    signal: AbortSignal.timeout(3000), cache: 'no-store', redirect: 'error'
                });
                if (!response.ok || (await response.json()).status !== 'ok') {
                    throw new Error('API health check failed');
                }
                if (!available.includes(origin)) available.push(origin);
            });
            // Start serving requests as soon as one address responds.
            pending = Promise.any(checks).catch(() => {
                pending = undefined;
            });
        }
        return pending;
    }

    return async (url, options = {}) => {
        const { signal } = options;
        const prefix = origins[0];
        if (!url.startsWith(prefix + '/api/') || (options.method && options.method !== 'GET')) {
            return transport(url, options);
        }
        signal?.throwIfAborted();
        if (!available.length) await discover();
        signal?.throwIfAborted();

        const index = cursor++ % (available.length || 1);
        const order = [...new Set([...available.slice(index), ...available.slice(0, index), ...origins])];
        for (const origin of order) {
            signal?.throwIfAborted();
            try {
                // Preserve response status, Retry-After, and cancellation of the original request.
                return await transport(origin + url.slice(prefix.length), options);
            } catch (error) {
                if (signal?.aborted || error.name !== 'TypeError') throw error;
                const failed = available.indexOf(origin);
                if (failed >= 0) available.splice(failed, 1);
                if (!available.length) pending = undefined;
                if (origin === order.at(-1)) throw error;
            }
        }
    };
}

export const apiFetch = import.meta.env?.PROD && import.meta.env.BASE_URL === '/oran-analiz-pro/' && import.meta.env.VITE_API_BASE_URL
    ? createApiFetch([
        import.meta.env.VITE_API_BASE_URL.replace(/\/$/, ''),
        'https://oran-api.78-135-77-252.sslip.io',
        'https://oran-api.2a01-f900-11-27e--1.sslip.io'
    ])
    : fetch;
