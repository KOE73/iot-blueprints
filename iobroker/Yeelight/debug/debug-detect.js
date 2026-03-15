require('./mock-iobroker.js');

// --- Утилиты (глобально, как в ioBroker) ---
const _utils = require('../core/YeelightUtils.js');
Object.assign(global, _utils); // clampInt, intToRgb, rgbToInt, normalizeBoolStrict, boolToYeelightPower, coerceValue

const _flow = require('../core/YeelightFlowParser.js');
Object.assign(global, _flow);  // parseFlowParams, parseFlowParamsForStartCf

const _caps = require('../core/YeelightCapabilities.js');
Object.assign(global, _caps);  // parseDiscoveryText, buildCaps, buildProfile

const { buildTxMap } = require('../core/YeelightCommands.js');
global.buildTxMap = buildTxMap;

// --- Классы ---
global.YeelightNet = require('../core/YeelightNet.js');
global.YeelightDevice = require('../core/YeelightDevice.js');

// --- Выберите файл для отладки ---
const DEBUG_SCRIPT = '../core/YeelightDetect.js';

log(`--- Loading ${DEBUG_SCRIPT} ---`);
const { yeelightDiscover } = require(DEBUG_SCRIPT);

// Вызываем детекцию вручную, так как при require она сама не запускается
log('--- Starting manual discovery ---');
yeelightDiscover(4000).then(res => {
    log(`Discovery finished. Found ${res.length} devices.`);
    res.forEach(d => {
        if (d.ip) {
            log(`- ${d.ip} [${d.id}] "${d.name}" (${d.model})`);
        } else {
            log(`- Unexpected response from ${d.from}`);
        }
    });
});



// Keep process alive
setInterval(() => { }, 10000);

