const utils = require("@iobroker/adapter-core");
const dgram = require('dgram');
const YeelightDevice = require("./core/YeelightDevice");
const { yeelightDiscover } = require("./core/YeelightDetect");

class YeelightV2 extends utils.Adapter {
    constructor(options) {
        super({
            ...options,
            name: "yeelight-lan-direct",
        });
        this.on("ready", this.onReady.bind(this));
        this.on("stateChange", this.onStateChange.bind(this));
        this.on("message", this.onMessage.bind(this));
        this.on("unload", this.onUnload.bind(this));

        this.instances = {}; // Map of host -> YeelightDevice
        this.discoverySocket = null;
    }

    async onReady() {
        this.log.info("Starting Yeelight LAN Direct Control (TCP/JSON-RPC)");
        this._setupGlobals();

        // Инициализируем глобальный кеш для YeelightDevice.js
        if (typeof global !== 'undefined') global.discoveredDevices = global.discoveredDevices || {};

        // 1. Инициализируем устройства из конфига
        const devices = this.config.devices || [];
        for (const dev of devices) {
            if (dev.ip && dev.enabled) {
                // Если в конфиге сохранен ID от прошлого Discovery, кладем его в кеш
                if (dev.id && global.discoveredDevices) {
                    global.discoveredDevices[dev.ip] = { id: dev.id, model: dev.model, caps: {} };
                }
                this._initDevice(dev);
            }
        }

        // 2. Запускаем фоновый слушатель SSDP (для отлова смены IP через NOTIFY)
        this._setupDiscoveryListener();

        this.subscribeStates("*");
    }

    _initDevice(dev) {
        const host = dev.ip;
        const name = dev.name || host.replace(/\./g, '_');
        const baseId = `${this.namespace}.${name}`;

        if (this.instances[host]) {
            this.log.debug(`Device ${host} already initialized.`);
            return;
        }

        this.log.info(`Initializing device: ${name} (${host})`);
        try {
            this.instances[host] = new YeelightDevice(host, baseId, dev.port || 55443);
        } catch (e) {
            this.log.error(`Failed to init device ${host}: ${e.message}`);
        }
    }

    /**
     * Слушаем порт 1982 в фоне. 
     * Если лампа пришлет SSDP пакет (Discovery или Notify), мы узнаем её новый IP по ID.
     */
    _setupDiscoveryListener() {
        try {
            this.discoverySocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            
            this.discoverySocket.on('message', (buf, rinfo) => {
                const text = buf.toString('utf8');
                const info = require('./core/YeelightCapabilities').parseDiscoveryText(text);
                
                if (info && info.id && info.ip) {
                    // Ищем в текущих инстансах устройство с ТАКИМ ЖЕ ID, но, возможно, другим IP
                    const knownHosts = Object.keys(this.instances);
                    for (const host of knownHosts) {
                        const deviceInstance = this.instances[host];
                        // Проверяем, совпадает ли ID (если YeelightDevice хранит его) 
                        // или просто сопоставляем по конфигу.
                        // Для надежности: если IP поменялся, а ID тот же - переподключаемся.
                        if (deviceInstance.ID === info.id && host !== info.ip) {
                            this.log.info(`Device ${info.id} changed IP from ${host} to ${info.ip}. Reconnecting...`);
                            deviceInstance.destroy();
                            delete this.instances[host];
                            this._initDevice(info); 
                            break;
                        }
                    }
                    this.log.debug(`[SSDP] Beacon from ${info.id} at ${info.ip}`);
                }
            });

            this.discoverySocket.on('error', (err) => {
                this.log.error(`Discovery Listener Error: ${err.message}`);
            });

            this.discoverySocket.bind(1982, () => {
                try {
                    this.discoverySocket.addMembership('239.255.255.250');
                    this.log.info("Background SSDP listener started on port 1982");
                } catch (e) {
                    this.log.warn("Could not join multicast group. NOTIFY packets might be missed.");
                }
            });
        } catch (e) {
            this.log.error(`Failed to setup discovery listener: ${e.message}`);
        }
    }

    onUnload(callback) {
        try {
            if (this.discoverySocket) {
                this.discoverySocket.close();
            }
            Object.values(this.instances).forEach(dev => dev.destroy());
            this.log.info("Yeelight V2 cleaned up everything...");
            callback();
        } catch (e) {
            callback();
        }
    }

    onStateChange(id, state) {
        if (!state || state.ack) return;
        const parts = id.split('.');
        const devName = parts[parts.length - 2];
        
        const host = Object.keys(this.instances).find(h => {
            const base = this.instances[h].BASE;
            return base.endsWith(`.${devName}`);
        });

        if (host && this.instances[host]) {
            // Processing happens inside YeelightDevice usually via global.on
        }
    }

    async onMessage(obj) {
        if (!obj || !obj.command) return;
        
        if (obj.command === "discover") {
            this.log.info("Starting discovery via Admin request...");
            try {
                const found = await yeelightDiscover(4000);
                this.log.info(`Discovery finished. Found ${found.length} devices.`);
                if (obj.callback) this.sendTo(obj.from, obj.command, found, obj.callback);
            } catch (e) {
                this.log.error(`Discovery error: ${e.message}`);
                if (obj.callback) this.sendTo(obj.from, obj.command, [], obj.callback);
            }
        }
    }

    _setupGlobals() {
        global.createState = (id, def, common) => {
            const fullId = id.includes('.') ? id : `${this.namespace}.${id}`;
            this.setObjectNotExists(fullId, {
                type: "state",
                common: {
                    name: common.name || id,
                    type: common.type || "mixed",
                    role: common.role || "state",
                    read: true,
                    write: true,
                    def: def
                },
                native: {}
            });
        };

        global.setState = (id, val, ack) => {
            this.setState(id, val, ack);
        };

        global.getState = (id, cb) => {
            this.getState(id, (err, state) => cb(err, state));
        };

        global.getStateAsync = async (id) => {
            return await this.getStateAsync(id);
        };

        global.on = (pattern, cb) => {
            this.on("stateChange", (id, state) => {
                if (!state) return;
                const match = (typeof pattern === 'string') ? id === pattern : pattern.test(id);
                if (match) {
                    cb({ id, state });
                }
            });
        };

        global.log = (msg, level) => {
            if (level === 'warn') this.log.warn(msg);
            else if (level === 'error') this.log.error(msg);
            else if (level === 'debug') this.log.debug(msg);
            else this.log.info(msg);
        };
        
        global.onStop = (cb) => {
            this.on("unload", cb);
        };
    }
}

if (require.main !== module) {
    module.exports = (options) => new YeelightV2(options);
} else {
    new YeelightV2();
}
