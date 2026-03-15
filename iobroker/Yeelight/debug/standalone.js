/**
 * Скрипт для локального запуска адаптера без полноценного ioBroker.
 * Позволяет проверить логику инициализации, Discovery и команд.
 */

// 1. Мокаем глобальные функции ioBroker (log, setState и т.д.)
require('./mock-iobroker.js');

// 2. Мокаем модуль @iobroker/adapter-core, чтобы main.js не падал при require
const path = require('path');
const Module = require('module');
const originalRequire = Module.prototype.require;

Module.prototype.require = function () {
    if (arguments[0] === '@iobroker/adapter-core') {
        return {
            Adapter: function (options) {
                // Возвращаем мок объекта Адаптера
                return {
                    name: options.name,
                    namespace: options.name + '.0',
                    config: {
                        // Здесь можно прописать тестовые устройства
                        devices: [
                            { enabled: true, name: 'TestLamp', ip: '192.168.199.100', port: 55443 }
                        ]
                    },
                    log: {
                        info: msg => console.log(`[INFO] ${msg}`),
                        warn: msg => console.log(`[WARN] ${msg}`),
                        error: msg => console.log(`[ERROR] ${msg}`),
                        debug: msg => console.log(`[DEBUG] ${msg}`)
                    },
                    on: (evt, cb) => {
                        console.log(`[Adapter] Subscribed to: ${evt}`);
                        if (evt === 'ready') setTimeout(cb, 100); // Симулируем готовность
                    },
                    subscribeStates: pattern => console.log(`[Adapter] Subscribing to states: ${pattern}`),
                    setState: (id, val, ack) => console.log(`[Adapter] setState: ${id} = ${val} (ack=${ack})`),
                    getState: (id, cb) => cb(null, { val: null }),
                    getStateAsync: async id => ({ val: null }),
                    setObjectNotExists: (id, obj) => console.log(`[Adapter] createObject: ${id}`)
                };
            }
        };
    }
    return originalRequire.apply(this, arguments);
};

// 3. Загружаем основной файл адаптера
console.log('--- Запуск адаптера в режиме STANDALONE ---');
const YeelightAdapter = require('../main.js');

// Теперь адаптер должен запуститься и попытаться найти лампу на 127.0.0.1
// Если у вас есть реальная лампа, поменяйте IP в блоке конфига выше.
