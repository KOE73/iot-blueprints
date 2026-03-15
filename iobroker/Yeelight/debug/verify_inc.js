require('./mock-iobroker.js');
Object.assign(global, require('../core/YeelightUtils.js'));
Object.assign(global, require('../core/YeelightFlowParser.js'));
Object.assign(global, require('../core/YeelightCapabilities.js'));
global.buildTxMap = require('../core/YeelightCommands.js').buildTxMap;
global.YeelightNet = require('../core/YeelightNet.js');
global.YeelightDevice = require('../core/YeelightDevice.js');

// 1) Check TX_MAP inc keys
const d = new YeelightDevice('127.0.0.1', 't.y', 55443);
const inc = Object.keys(d.TX_MAP).filter(k => /_UP|_DOWN|_CW|_CCW/.test(k));
console.log('INC_KEYS:', inc);
console.log('INCREMENTS:', JSON.stringify(d.INCREMENTS));

// 2) Check profile incButtons
const caps = buildCaps(new Set(['set_ct_abx', 'set_hsv', 'toggle']));
const p = buildProfile(caps);
console.log('INC_BTNS:', p.incButtons.map(b => b.label));

process.exit(0);
