/**
 * Mock ioBroker globals for local debugging
 */

global.log = function (msg, level = 'info') {
    const timestamp = new Date().toISOString().replace(/T/, ' ').replace(/\..+/, '');
    console.log(`[${timestamp}] [${level.toUpperCase()}] ${msg}`);
};

global.states = {};

global.setState = function (id, val, ack, callback) {
    global.log(`setState: ${id} = ${val} (ack=${ack})`);
    global.states[id] = { val, ack, ts: Date.now() };
    if (typeof callback === 'function') callback();
};

global.getState = function (id, callback) {
    const state = global.states[id] || { val: null, ack: true };
    if (typeof callback === 'function') {
        callback(null, state);
    }
    return state;
};

global.getStateAsync = async function (id) {
    return global.states[id] || { val: null, ack: true };
};

global.on = function (pattern, callback) {
    global.log(`Subscription created for: ${pattern}`);
    // In a real mock, we might want to trigger this when setState is called
};

global.createState = function (id, val, common) {
    if (!global.states[id]) {
        global.log(`createState: ${id} (def=${val})`);
        global.states[id] = { val: val, ack: true };
    }
};

global.onStop = function (callback, timeout) {
    process.on('SIGINT', async () => {
        global.log('Stopping...');
        if (typeof callback === 'function') {
            await callback();
        }
        process.exit();
    });
};

global.Buffer = Buffer;
global.require = require;
