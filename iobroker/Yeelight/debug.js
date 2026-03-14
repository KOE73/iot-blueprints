require('./mock-iobroker.js');

// --- Утилиты (глобально, как в ioBroker) ---
const _utils = require('./YeelightUtils.js');
Object.assign(global, _utils); // clampInt, intToRgb, rgbToInt, normalizeBoolStrict, boolToYeelightPower, coerceValue

const _flow = require('./YeelightFlowParser.js');
Object.assign(global, _flow);  // parseFlowParams, parseFlowParamsForStartCf

const _caps = require('./YeelightCapabilities.js');
Object.assign(global, _caps);  // parseDiscoveryText, buildCaps, buildProfile

const { buildTxMap } = require('./YeelightCommands.js');
global.buildTxMap = buildTxMap;

// --- Классы ---
global.YeelightNet = require('./YeelightNet.js');
global.YeelightDevice = require('./YeelightDevice.js');

// --- Выберите файл для отладки ---
//const DEBUG_SCRIPT = './Run.js';
const DEBUG_SCRIPT = './YeelightDetect.js';

log(`--- Loading ${DEBUG_SCRIPT} ---`);
require(DEBUG_SCRIPT);

// Keep process alive
setInterval(() => { }, 10000);

