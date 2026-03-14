/**
 * panel-server.js — Yeelight visual debug panel
 * Standalone entry point (replaces debug.js for UI mode).
 * No npm deps: HTTP + SSE + fetch.
 *
 * Open http://localhost:3000 after launch.
 */

require('./mock-iobroker.js');

// Load global helpers (same order as debug.js)
Object.assign(global, require('./YeelightUtils.js'));
Object.assign(global, require('./YeelightFlowParser.js'));
global.buildTxMap = require('./YeelightCommands.js').buildTxMap;
global.YeelightNet = require('./YeelightNet.js');

// --- Capture device instances ---
const devices = {};
global.YeelightDevice = class extends require('./YeelightDevice.js') {
    constructor(host, baseName, port) {
        super(host, baseName, port);
        const name = baseName.split('.').pop();
        devices[name] = this;
        log(`[Panel] registered device: ${name}`);
    }
};

// --- SSE broadcast ---
const sseClients = [];
function broadcast(data) {
    const msg = `data: ${JSON.stringify(data)}\n\n`;
    sseClients.forEach(r => { try { r.write(msg); } catch (e) { } });
}

// Patch setState to emit SSE events on every state change
const _origSetState = global.setState;
global.setState = (id, val, ack, cb) => {
    _origSetState(id, val, ack, cb);
    broadcast({ type: 'state', id, val });
};

// --- HTTP server ---
const http = require('http');
const fs = require('fs');
const path = require('path');

http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    // SSE stream
    if (url.pathname === '/events') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
        });
        sseClients.push(res);
        // Send current state snapshot immediately
        res.write(`data: ${JSON.stringify({ type: 'init', states: global.states })}\n\n`);
        req.on('close', () => sseClients.splice(sseClients.indexOf(res), 1));
        return;
    }

    // CORS preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'Content-Type',
        });
        res.end();
        return;
    }

    // Command endpoint: { device, action, params }
    if (url.pathname === '/cmd' && req.method === 'POST') {
        let body = '';
        req.on('data', d => body += d);
        req.on('end', () => {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
            try {
                const { device, action, params = [] } = JSON.parse(body);
                const dev = devices[device];
                if (!dev) return res.end(JSON.stringify({ ok: false, error: 'device not found' }));
                if (typeof dev[action] !== 'function') return res.end(JSON.stringify({ ok: false, error: `no method: ${action}` }));
                dev[action](...params);
                res.end(JSON.stringify({ ok: true }));
            } catch (e) {
                res.end(JSON.stringify({ ok: false, error: e.message }));
            }
        });
        return;
    }

    // Serve panel.html
    if (url.pathname === '/' || url.pathname === '/panel.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(path.join(__dirname, 'panel.html'), 'utf8'));
        return;
    }

    res.writeHead(404);
    res.end('Not found');
}).listen(3000, () => {
    log('[Panel] 🚀  http://localhost:3000');
    launchChrome('http://localhost:3000');
});

// --- Chrome auto-launch (isolated profile, separate process) ---
function launchChrome(url) {
    const { spawn } = require('child_process');
    const os = require('os');

    const chromePaths = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    ];

    const chromePath = chromePaths.find(p => {
        try { require('fs').accessSync(p); return true; } catch { return false; }
    });

    if (!chromePath) {
        log('[Panel] Chrome not found — open http://localhost:3000 manually', 'warn');
        return;
    }

    const profileDir = require('path').join(os.tmpdir(), 'yeelight-panel-chrome-profile');
    spawn(chromePath, [
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        url,
    ], { detached: true, stdio: 'ignore' }).unref();

    log(`[Panel] Chrome opened: ${url}  (profile: ${profileDir})`);
}

// Load Run.js — devices are created and registered via the patched constructor
require('./Run.js');

setInterval(() => { }, 10000);
onStop(() => { }, 2000);
