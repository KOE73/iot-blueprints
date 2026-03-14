require('./mock-iobroker.js');

// Make classes available globally (как в ioBroker)
global.YeelightNet = require('./YeelightNet.js');
global.YeelightDevice = require('./YeelightDevice.js');

// --- Выберите файл для отладки ---
const DEBUG_SCRIPT = './Run.js';
//const DEBUG_SCRIPT = './YeelightDetect.js';

log(`--- Loading ${DEBUG_SCRIPT} ---`);
require(DEBUG_SCRIPT);

// Keep process alive
setInterval(() => { }, 10000);
