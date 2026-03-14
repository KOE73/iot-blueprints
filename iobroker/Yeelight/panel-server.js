/**
 * panel-server.js — Yeelight visual debug panel
 * Standalone entry point (replaces debug.js for UI mode).
 *
 * Flow:
 *  1. Load mocks + global helpers
 *  2. Run SSDP discovery (2 sec)
 *  3. Store discovered device info in global.discoveredDevices
 *  4. Start HTTP + SSE server
 *  5. Load Run.js — YeelightDevice reads caps from discoveredDevices
 *  6. Launch isolated Chrome window
 */

require('./mock-iobroker.js');

// Load global helpers (same order as debug.js)
Object.assign(global, require('./YeelightUtils.js'));
Object.assign(global, require('./YeelightFlowParser.js'));
Object.assign(global, require('./YeelightCapabilities.js'));  // parseDiscoveryText, buildCaps, buildProfile
global.buildTxMap    = require('./YeelightCommands.js').buildTxMap;
global.YeelightNet   = require('./YeelightNet.js');

const { yeelightDiscover } = require('./YeelightDetect.js');
const { buildProfile }     = require('./YeelightCapabilities.js');

// --- Capture device instances ---
const devices = {};
global.YeelightDevice = class extends require('./YeelightDevice.js') {
    constructor(host, baseName, port) {
        super(host, baseName, port);
        const name = baseName.split('.').pop();
        devices[name] = this;
        log(`[Panel] registered device: ${name}  model=${this.model || '?'}`);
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
const fs   = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    // SSE stream
    if (url.pathname === '/events') {
        res.writeHead(200, {
            'Content-Type':  'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection':    'keep-alive',
            'Access-Control-Allow-Origin': '*',
        });
        sseClients.push(res);
        // Build dynamic profiles from discovered caps
        const profiles = buildDynamicProfiles();
        res.write(`data: ${JSON.stringify({ type: 'init', states: global.states, profiles })}\n\n`);
        req.on('close', () => sseClients.splice(sseClients.indexOf(res), 1));
        return;
    }

    // CORS preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin':  '*',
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
                if (!dev)                              return res.end(JSON.stringify({ ok: false, error: 'device not found' }));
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
});

// Build per-device profiles from their caps (falls back to device-profiles.js)
function buildDynamicProfiles() {
    const staticProfiles = (() => {
        try { return require('./device-profiles.js'); } catch (e) { return {}; }
    })();

    const result = {};
    Object.entries(devices).forEach(([name, dev]) => {
        result[name] = buildProfile(dev.caps)          // auto from discovery
                    || staticProfiles[name]             // manual override
                    || staticProfiles.__default__       // fallback
                    || null;
    });
    return result;
}

// --- Auto-launch Chrome ---
function launchChrome(url) {
    const { spawn } = require('child_process');
    const os = require('os');

    const chromePaths = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    ];

    const chromePath = chromePaths.find(p => {
        try { fs.accessSync(p); return true; } catch { return false; }
    });

    if (!chromePath) {
        log('[Panel] Chrome not found — open http://localhost:3000 manually', 'warn');
        return;
    }

    const profileDir = path.join(os.tmpdir(), 'yeelight-panel-chrome-profile');
    spawn(chromePath, [
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        url,
    ], { detached: true, stdio: 'ignore' }).unref();

    log(`[Panel] Chrome opened: ${url}`);
}

// --- Main startup sequence ---
log('[Panel] Starting SSDP discovery (2 sec)...');

yeelightDiscover(2000).then(discovered => {
    global.discoveredDevices = {};
    discovered.forEach(d => {
        if (d.ip) {
            global.discoveredDevices[d.ip] = d;
            log(`[Panel] Discovered: ${d.ip}  model=${d.model}  caps=${JSON.stringify(d.caps)}`);
        }
    });

    // Start HTTP server after discovery
    server.listen(3000, () => {
        log('[Panel] 🚀  http://localhost:3000');
        launchChrome('http://localhost:3000');
    });

    // Load devices from Run.js (they will use global.discoveredDevices for caps)
    require('./Run.js');

}).catch(err => {
    log(`[Panel] Discovery error: ${err.message}`, 'warn');
    server.listen(3000, () => {
        log('[Panel] 🚀  http://localhost:3000 (no discovery)');
        launchChrome('http://localhost:3000');
    });
    require('./Run.js');
});

setInterval(() => { }, 10000);
onStop(() => { }, 2000);
