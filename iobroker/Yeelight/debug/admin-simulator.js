/**
 * admin-simulator.js — полный симулятор окружения ioBroker для разработки
 *
 * Что делает:
 *   1. Служит admin/index_m.html (на порту 8081) с работающим реальным Discovery
 *      - sendTo('discover') → запускает настоящий yeelightDiscover
 *   2. Служит dev-panel.html (встроенный) — карточки устройств как в panel.html
 *      - Сразу после старта делает Discovery и строит карточки для найденных ламп
 *      - Кнопки отправляют реальные команды на лампы (TCP JSON-RPC через YeelightDevice)
 *   3. Открывает оба окна в Chrome
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

// ─── Пути ─────────────────────────────────────────────────────────────────────
const YEELIGHT_DIR = path.join(__dirname, '..');
const ADMIN_DIR = path.join(YEELIGHT_DIR, 'admin');
const LIB_DIR = path.join(YEELIGHT_DIR, 'lib');
const PANEL_DIR = path.join(YEELIGHT_DIR, 'panel');

const PORT_ADMIN = 8081;
const PORT_PANEL = 8082;

// ─── Подготовка ioBroker-окружения для YeelightDevice ─────────────────────────
// Используем тот же мок, что и в debug-detect.js / standalone.js
require('./mock-iobroker.js');

// Дополнительно: подтягиваем все утилиты в global (как в debug-detect.js)
const _utils = require('../core/YeelightUtils.js');
Object.assign(global, _utils);
const _flow = require('../core/YeelightFlowParser.js');
Object.assign(global, _flow);
const _caps = require('../core/YeelightCapabilities.js');
Object.assign(global, _caps);
const { buildTxMap } = require('../core/YeelightCommands.js');
global.buildTxMap = buildTxMap;
global.YeelightNet = require('../core/YeelightNet.js');
const YeelightDevice = require('../core/YeelightDevice.js');
const { yeelightDiscover } = require('../core/YeelightDetect.js');

// ─── Глобальные хранилища состояний ───────────────────────────────────────────
const devices = {};   // host -> YeelightDevice instance
const states = {};   // stateId -> { val }
const sseClients = [];   // SSE-клиенты панели

// Патчим глобальный setState: помимо записи в states[], рассылаем SSE-обновление
const _origSetState = global.setState;
global.setState = (id, val, ack, callback) => {
    states[id] = { val };
    sseClients.forEach(res => {
        try { res.write(`data: ${JSON.stringify({ type: 'state', id, val })}\n\n`); } catch (e) { }
    });
    _origSetState && _origSetState(id, val, ack, callback);
};

global.discoveredDevices = {};

// ─── Инициализация устройства адаптером ───────────────────────────────────────
function initDevice(info) {
    const host = info.ip;
    if (devices[host]) return;

    if (info.id) {
        global.discoveredDevices[host] = { id: info.id, model: info.model, caps: info.caps || {} };
    }

    const baseName = `0_userdata.0.yeelight.${info.name || host.replace(/\./g, '_')}`;
    console.log(`[Sim] Init device: ${info.name || info.id} (${host})`);
    try {
        devices[host] = new YeelightDevice(host, baseName, info.port || 55443);
    } catch (e) {
        console.error(`[Sim] Init failed for ${host}: ${e.message}`);
    }
}

// ─── Запуск начального Discovery ──────────────────────────────────────────────
let discoveredList = [];

async function runDiscovery(timeoutMs = 4000) {
    console.log('[Sim] Starting Discovery...');
    try {
        const found = await yeelightDiscover(timeoutMs);
        console.log(`[Sim] Discovery done. Found: ${found.length}`);
        found.forEach(d => {
            if (d.ip && d.id) {
                const existing = discoveredList.find(x => x.id === d.id);
                if (!existing) discoveredList.push(d);
                initDevice(d);
            }
        });
        return found;
    } catch (e) {
        console.error(`[Sim] Discovery error: ${e.message}`);
        return [];
    }
}

// ─── Профили устройств для панели ─────────────────────────────────────────────
function getProfiles() {
    const profiles = {};
    discoveredList.forEach(d => {
        if (d.caps && Object.keys(d.caps).length > 0) {
            profiles[d.name || d.id] = _caps.buildProfile(d.caps);
        }
    });
    return profiles;
}

// ─── Сервер 1: Admin UI (index_m.html) ────────────────────────────────────────
const adminServer = http.createServer(async (req, res) => {
    let filePath = req.url === '/' ? '/index_m.html' : req.url;

    // API: реальный Discovery вместо фейкового sendTo
    if (req.method === 'POST' && filePath === '/api/discover') {
        const found = await runDiscovery(4000);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found));
        return;
    }

    // Мок adapter-settings.js – реальный sendTo через наш /api/discover
    if (filePath.includes('adapter-settings.js')) {
        const savedDevicesJson = JSON.stringify(discoveredList.map(d => ({
            enabled: true, id: d.id, name: d.name || '', ip: d.ip, model: d.model, port: d.port || 55443
        })));
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(`
            window.socket = { emit: () => {}, on: () => {} };
            window.instance = 0;
            window.namespace = 'yeelight-lan-direct.0';
            var namespace = 'yeelight-lan-direct.0';
            window.common = {};
            var systemDictionary = {};
            window.systemDictionary = systemDictionary;
            window.systemLang = 'ru';
            var systemLang = 'ru';

            var __mockSettings = { devices: ${savedDevicesJson} };

            function translateAll() {}

            function values2table(tableId, values, onChange) {
                const container = document.querySelector('#' + tableId);
                if (!container) return;
                const table = container.querySelector('.table-values');
                if (!table) return;
                let tbody = table.querySelector('tbody');
                if (!tbody) { tbody = document.createElement('tbody'); table.appendChild(tbody); }
                Array.from(tbody.querySelectorAll('tr.table-row')).forEach(r => r.remove());
                (values || []).forEach((v) => {
                    const tr = document.createElement('tr');
                    tr.className = 'table-row';
                    tr.innerHTML =
                        '<td><label><input type="checkbox" class="filled-in"' + (v.enabled ? ' checked' : '') + '><span></span></label></td>' +
                        '<td><input type="text" value="' + (v.id || '') + '" class="browser-default" style="border:1px solid #ddd;padding:4px;width:100%"></td>' +
                        '<td><input type="text" value="' + (v.ip || '') + '" class="browser-default" style="border:1px solid #ddd;padding:4px;width:100%"></td>' +
                        '<td><input type="text" value="' + (v.port || 55443) + '" class="browser-default" style="border:1px solid #ddd;padding:4px;width:100%"></td>' +
                        '<td><input type="text" value="' + (v.model || '') + '" class="browser-default" style="border:1px solid #ddd;padding:4px;width:100%"></td>' +
                        '<td><input type="text" value="' + (v.name || '') + '" class="browser-default" style="border:1px solid #ddd;padding:4px;width:100%"></td>' +
                        '<td><a class="btn-small red" onclick="this.closest(\\'tr\\').remove()"><i class="material-icons">delete</i></a></td>';
                    tbody.appendChild(tr);
                });
            }

            function table2values(tableId) {
                const rows = document.querySelectorAll('#' + tableId + ' tr.table-row');
                return Array.from(rows).map(tr => {
                    const inputs = tr.querySelectorAll('input');
                    return {
                        enabled: inputs[0].checked,
                        id:      inputs[1].value,
                        ip:      inputs[2].value,
                        port:    parseInt(inputs[3].value) || 55443,
                        model:   inputs[4].value,
                        name:    inputs[5].value
                    };
                });
            }

            function sendTo(instance, cmd, data, cb) {
                if (cmd !== 'discover') return cb([]);
                const btn = document.getElementById('discover');
                console.log('[sim] sendTo: discover → calling real /api/discover ...');
                fetch('/api/discover', { method: 'POST' })
                    .then(r => r.json())
                    .then(list => cb(list))
                    .catch(() => cb([]));
            }

            document.addEventListener('DOMContentLoaded', () => {
                if (typeof load === 'function') load(__mockSettings, () => {});
            });
        `);
        return;
    }

    // Мок системных файлов ioBroker
    if (filePath.includes('socket.io.js')) {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('window.io = { connect: () => ({ on: () => {}, emit: () => {} }) };');
        return;
    }
    if (filePath.includes('adapter.css')) {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end('body { font-family: sans-serif; }');
        return;
    }

    // Игнорируем запрос на favicon
    if (filePath === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Файлы из /lib/
    let fullPath;
    if (filePath.startsWith('/lib/')) {
        let relPath = filePath.replace('/lib/', '');
        if (relPath.includes('jquery-3.2.1.min.js')) relPath = 'js/jquery.min.js';
        if (relPath.includes('materialize.js')) relPath = 'js/materialize.min.js';
        if (relPath.includes('materialize.css')) relPath = 'css/materialize.min.css';
        fullPath = path.join(LIB_DIR, relPath);
    } else {
        fullPath = path.join(ADMIN_DIR, filePath);
    }

    serveFile(fullPath, res, req.url);
});

// ─── Сервер 2: Device Panel (panel.html с реальными устройствами) ──────────────
const panelServer = http.createServer(async (req, res) => {
    const url = req.url;

    // SSE-канал для live-обновления состояний
    if (url === '/events') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
        });
        res.write('\n');
        sseClients.push(res);

        // Отправляем текущее состояние
        const initMsg = { type: 'init', states, profiles: getProfiles() };
        res.write(`data: ${JSON.stringify(initMsg)}\n\n`);

        req.on('close', () => {
            const i = sseClients.indexOf(res);
            if (i !== -1) sseClients.splice(i, 1);
        });
        return;
    }

    // API: команды на устройство
    if (url === '/cmd' && req.method === 'POST') {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', () => {
            try {
                const { device, action, params } = JSON.parse(body);
                const devName = device;
                const dev = Object.values(devices).find(d => {
                    const base = d.BASE;
                    return base.endsWith('.' + devName);
                });
                if (dev && typeof dev[action] === 'function') {
                    dev[action](...(params || []));
                } else if (dev && action === 'sendYeelight') {
                    dev.sendYeelight(params[0], params[1]);
                }
            } catch (e) { console.error('[Panel /cmd]', e.message); }
            res.writeHead(204); res.end();
        });
        return;
    }

    // API: явный discovery из панели
    if (url === '/api/discover' && req.method === 'POST') {
        const found = await runDiscovery(4000);
        // Уведомляем SSE-клиентов о новых профилях
        const initMsg = { type: 'init', states, profiles: getProfiles() };
        sseClients.forEach(r => { try { r.write(`data: ${JSON.stringify(initMsg)}\n\n`); } catch (e) { } });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(found));
        return;
    }

    // Игнорируем запрос на favicon
    if (url === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
    }

    // Отдаём panel.html из папки panel/
    const filePath = url === '/' ? '/panel.html' : url;
    const fullPath = path.join(PANEL_DIR, filePath);
    serveFile(fullPath, res, url);
});

// ─── Утилита для отдачи файлов ─────────────────────────────────────────────────
function serveFile(fullPath, res, originalUrl) {
    if (fs.existsSync(fullPath) && fs.lstatSync(fullPath).isFile()) {
        const ext = path.extname(fullPath);
        const ct = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' }[ext] || 'text/plain';
        res.writeHead(200, { 'Content-Type': ct });
        fs.createReadStream(fullPath).pipe(res);
    } else {
        res.writeHead(404);
        res.end('Not found: ' + originalUrl + '\n→ ' + fullPath);
    }
}

// ─── Запуск ────────────────────────────────────────────────────────────────────
const { launchChrome } = require('./browser-utils.js');

// Сначала запускаем Discovery, потом поднимаем серверы
runDiscovery(4000).then(() => {
    adminServer.listen(PORT_ADMIN, () => {
        const adminUrl = `http://localhost:${PORT_ADMIN}/index_m.html`;
        console.log(`\n🛠  ADMIN UI  → ${adminUrl}`);
        launchChrome(adminUrl);
    });

    panelServer.listen(PORT_PANEL, () => {
        const panelUrl = `http://localhost:${PORT_PANEL}/panel.html`;
        console.log(`💡 DEVICE PANEL → ${panelUrl}`);
        launchChrome(panelUrl);
    });

    console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  Симулятор запущен. Найдено ламп: ${discoveredList.length}
  Admin: http://localhost:${PORT_ADMIN}/index_m.html
  Panel: http://localhost:${PORT_PANEL}/panel.html
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);
});
