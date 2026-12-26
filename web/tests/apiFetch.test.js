import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiFetch } from '../frontend/src/utils/apiFetch.js';

const origins = ['https://primary.test', 'https://extra.test', 'https://ipv6.test'];
const path = '/api/fetch-match?home=Den%20Haag&away=PSV';
const url = origins[0] + path;
const ok = () => Response.json({ status: 'ok' });

for (const ids of [[0, 1, 2], [0, 1], [1, 2], [0, 2], [0], [1], [2]]) {
    test('Pages uses reachable endpoints ' + ids, async () => {
        const calls = [];
        const send = createApiFetch(origins, async (target, options) => {
            const id = origins.indexOf(new URL(target).origin);
            if (!ids.includes(id)) throw new TypeError('no route');
            if (!target.endsWith('/health')) {
                assert.equal(options.headers['X-Lookup-Intent'], 'observe');
                assert.equal(target, origins[id] + path);
                calls.push(id);
            }
            return ok();
        });
        for (let i = 0; i < 6; i++) await send(url, { headers: { 'X-Lookup-Intent': 'observe' } });
        assert.deepEqual(calls, Array.from({ length: 6 }, (_, i) => ids[i % ids.length]));
    });
}

test('a transport failure switches addresses, but HTTP 429 stays authoritative', async () => {
    const calls = [];
    const send = createApiFetch(origins, async target => {
        if (target.endsWith('/health')) return ok();
        calls.push(new URL(target).origin);
        if (target.startsWith(origins[0])) throw new TypeError('offline');
        return new Response('', { status: 429, headers: { 'Retry-After': '20' } });
    });
    const response = await send(url);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('Retry-After'), '20');
    assert.deepEqual(calls, origins.slice(0, 2));
});

test('cancellation does not trigger another request', async () => {
    let count = 0;
    const controller = new AbortController();
    const send = createApiFetch(origins, async target => {
        if (target.endsWith('/health')) return ok();
        count++;
        controller.abort();
        throw controller.signal.reason;
    });
    await assert.rejects(send(url, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(count, 1);
});

test('discovery recovers after all endpoints were offline', async () => {
    let offline = true;
    const send = createApiFetch(origins, async () => {
        if (offline) throw new TypeError('offline');
        return ok();
    });
    await assert.rejects(send(url), TypeError);
    offline = false;
    assert.equal((await send(url)).status, 200);
});
