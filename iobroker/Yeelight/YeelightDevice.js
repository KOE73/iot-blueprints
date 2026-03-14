// JavaScript source code
/**
 * Класс управления устройством Yeelight для ioBroker
 * Инкапсулирует сетевое взаимодействие, парсинг состояний и логику команд.
 */
class YeelightDevice {
    constructor(host, baseName, port = 55443) {
        // --- Настройки и константы ---
        this.HOST = host;
        this.PORT = port;
        this.BASE = baseName;

        this.YEELIGHT_EFFECT = 'smooth';
        this.YEELIGHT_DURATION_MS = 300;
        this.HSV_DEFAULT_SAT = 100;
        this.HSV_DEFAULT_HUE = 0;
        this.LOG_RAW = true;
        this.COERCE_NUMBERS = true;

        this.cmdId = 1;
        this.lastFlowStepsCount = 0;

        // --- Метаданные ---
        this.GET_PROP_KEYS = [
            'power',
            'bright',
            'ct',
            'active_mode',
            'bg_power',
            'bg_bright',
            'bg_rgb',
            'bg_lmode',
            'nl_br',
            'name',
        ];

        this.BOOL_PROPS = new Set(['power', 'main_power', 'bg_power']);

        this.PROP_META = {
            power: { type: 'boolean', role: 'switch' },
            main_power: { type: 'boolean', role: 'switch' },
            bg_power: { type: 'boolean', role: 'switch' },
            active_mode: { type: 'number', role: 'state' },
            bright: { type: 'number', role: 'level.dimmer' },
            active_bright: { type: 'number', role: 'level.dimmer' },
            ct: { type: 'number', role: 'level.color.temperature' },
            bg_bright: { type: 'number', role: 'level.dimmer' },
            bg_ct: { type: 'number', role: 'level.color.temperature' },
            bg_lmode: { type: 'number', role: 'state' },
            nl_br: { type: 'number', role: 'level.dimmer' },
            name: { type: 'string', role: 'info.name' },
        };

        // --- Карта команд (TX_MAP) ---
        this.TX_MAP = {
            ON_CT: { title: 'ON_CT', isButton: true, jsMethod: () => this.yeelightOnCT() },
            ON_NORMAL: { title: 'ON_NORMAL', isButton: true, jsMethod: () => this.yeelightOnNormal() },
            ON_RGB: { title: 'ON_RGB', isButton: true, jsMethod: () => this.yeelightOnRGB() },
            ON_HSV: { title: 'ON_HSV', isButton: true, jsMethod: () => this.yeelightOnHSV() },
            ON_FLOW: { title: 'ON_FLOW', isButton: true, jsMethod: () => this.yeelightOnFlow() },
            ON_NIGHT: { title: 'ON_NIGHT', isButton: true, jsMethod: () => this.yeelightOnNight() },
            OFF: { title: 'OFF', isButton: true, jsMethod: () => this.yeelightOff() },
            ON_BG: { title: 'ON_CT', isButton: true, jsMethod: () => this.yeelightBgOn() },
            OFF_BG: { title: 'OFF_CT', isButton: true, jsMethod: () => this.yeelightBgOff() },

            power: val => ({
                method: 'set_power',
                params: [this.boolToYeelightPower(val), this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS],
            }),
            bright: val => {
                const v = this.clampInt(val, 1, 100);
                return v === null
                    ? null
                    : { method: 'set_bright', params: [v, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            bg_bright: val => {
                const v = this.clampInt(val, 1, 100);
                return v === null
                    ? null
                    : { method: 'bg_set_bright', params: [v, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            ct: val => {
                const v = this.clampInt(val, 2700, 6500);
                return v === null
                    ? null
                    : { method: 'set_ct_abx', params: [v, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            active_mode: val => {
                const v = this.clampInt(val, 0, 1);
                return v === null
                    ? null
                    : {
                        method: 'set_power',
                        params: ['on', this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS, v === 1 ? 5 : 0],
                    };
            },
            flow_params: val => {
                if (!val || val === '0' || val === false) {
                    this.sendYeelight('stop_cf', []);
                    return null;
                }
                const parsed = this.parseFlowParamsForStartCf(val);
                return parsed ? { method: 'start_cf', params: [parsed.count, parsed.action, parsed.expr] } : null;
            },
            bg_rgb: val => {
                const v = this.clampInt(val, 0, 16777215);
                return v === null
                    ? null
                    : { method: 'bg_set_rgb', params: [v, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            bg_hue: async val => {
                const hue = this.clampInt(val, 0, 359);
                const st = await getStateAsync(`${this.BASE}.bg_sat`);
                let sat = st?.val !== null ? this.clampInt(st.val, 0, 100) : 100;
                return { method: 'bg_set_hsv', params: [hue, sat, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            bg_sat: async val => {
                const sat = this.clampInt(val, 0, 100);
                const hState = await getStateAsync(`${this.BASE}.bg_hue`);
                let hue = hState?.val !== null ? this.clampInt(hState.val, 0, 359) : 0;
                return { method: 'bg_set_hsv', params: [hue, sat, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            hue: async val => {
                const hue = this.clampInt(val, 0, 359);
                const satState = await getStateAsync(`${this.BASE}.sat`);
                let sat = satState?.val !== null ? this.clampInt(satState.val, 0, 100) : this.HSV_DEFAULT_SAT;
                return { method: 'set_hsv', params: [hue, sat, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            sat: async val => {
                const sat = this.clampInt(val, 0, 100);
                const hueState = await getStateAsync(`${this.BASE}.hue`);
                let hue = hueState?.val !== null ? this.clampInt(hueState.val, 0, 359) : this.HSV_DEFAULT_HUE;
                return { method: 'set_hsv', params: [hue, sat, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS] };
            },
            bg_ct: val => ({
                method: 'bg_set_ct_abx',
                params: [this.clampInt(val, 2700, 6500), this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS],
            }),
            name: val => (val ? { method: 'set_name', params: [String(val)] } : null),
            bg_r: () => ({ jsMethod: () => this.sendBgRgbFromComponents() }),
            bg_g: () => ({ jsMethod: () => this.sendBgRgbFromComponents() }),
            bg_b: () => ({ jsMethod: () => this.sendBgRgbFromComponents() }),
        };

        this.logInfo('Init net');
        // --- Инициализация сети ---
        this.yNet = new YeelightNet(this.HOST, this.PORT, {
            onLine: line => this.handleLine(line),
            onStatus: (status, msg) => this.onNetStatus(status, msg),
            interval: 150,
        });

        this.logInfo('Init all');
        this.init();
    }

    // --- Системные методы ---
    logDebug(msg) {
        if (this.LOG_RAW) log(`[YeelightDevice ${this.HOST}] ${msg}`, 'info'); //debug
    }

    logInfo(msg) {
        log(`[YeelightDevice ${this.HOST}] ${msg}`, 'info');
    }

    logWarn(msg) {
        log(`[YeelightDevice ${this.HOST}] ${msg}`, 'warn');
    }

    logError(msg) {
        log(`[YeelightDevice ${this.HOST}] ${msg}`, 'error');
    }

    init() {
        this.ensureState(`${this.BASE}._connected`, { name: 'connected', type: 'number' });
        this.ensureState(`${this.BASE}._last_error`, { name: 'last_error', type: 'string' });

        this.logDebug('initButtons...');
        this.initButtons();
        this.logDebug('initSubscriptions...');
        this.initSubscriptions();
        this.logDebug('yNet.connect...');
        this.yNet.connect();
    }

    onNetStatus(status, msg) {
        this.logInfo(`onNetStatus status=${status} msg=${msg}`);
        this.safeSetState('_connected', status);
        if (status === 1) {
            this.syncYeelightProps();
            this.safeSetState('_last_error', 'OK');
        } else this.safeSetState('_last_error', msg);
    }

    syncYeelightProps() {
        this.logDebug('Syncing props. send get_prop...');
        this.sendYeelight('get_prop', this.GET_PROP_KEYS);
    }

    sendYeelight(method, params) {
        return this.yNet.send(method, params, this.cmdId++);
    }

    // --- Прием и парсинг ---

    handleLine(line) {
        const raw = line.trim();
        if (!raw) return;
        this.logDebug(`RAW ${raw}`);

        let msg;
        try {
            msg = JSON.parse(raw);
        } catch (e) {
            return;
        }

        // 1. Пытаемся обработать как результат синхронизации (get_prop)
        if (this.tryParseGetPropResult(msg)) return;

        // 2. Обработка уведомлений (props)

        if (msg && msg.method === 'props' && msg.params && typeof msg.params === 'object') {
            Object.keys(msg.params).forEach(k => this.processIncomingProp(k, msg.params[k]));
            this.safeSetState('_last_props_json', msg);
            this.safeSetState('_last_seen_ts', Date.now());
            return;
        }
        this.safeSetState('_last_other_json', msg);
    }

    tryParseGetPropResult(msg) {
        this.logDebug(`tryParseGetPropResult ${JSON.stringify(msg)}`);
        if (!msg.result || !Array.isArray(msg.result) || msg.result.length !== this.GET_PROP_KEYS.length) {
            return false;
        }

        msg.result.forEach((val, index) => {
            const key = this.GET_PROP_KEYS[index];
            if (key) this.processIncomingProp(key, val);
            this.logDebug(`tryParseGetPropResult key:val=${key}:${val}`);
        });
        return true;
    }

    processIncomingProp(k, rawVal) {
        const v = this.coerceValue(rawVal);
        this.safeSetState(k, v);

        if (k === 'flow_params' && typeof v === 'string') {
            const parsed = this.parseFlowParams(v);
            if (parsed) {
                this.safeSetState('flow.count', parsed.count);
                this.safeSetState('flow.action', parsed.action);
                this.safeSetState('flow.steps_json', parsed.steps);
                this.safeSetState('flow.parse_error', null);
                const newCount = parsed.steps.length;
                for (let i = 0; i < newCount; i++) this.writeFlowStep(i, parsed.steps[i]);
                for (let i = newCount; i < this.lastFlowStepsCount; i++) this.writeFlowStep(i, null);
                this.lastFlowStepsCount = newCount;
                this.safeSetState('flow.steps_count', newCount);
            } else {
                this.safeSetState('flow.parse_error', 'unable_to_parse');
                for (let i = 0; i < this.lastFlowStepsCount; i++) this.writeFlowStep(i, null);
                this.lastFlowStepsCount = 0;
                this.safeSetState('flow.steps_count', 0);
            }
        }

        if (k === 'bg_rgb' && typeof v === 'number') {
            const rgb = this.intToRgb(v);
            if (rgb) {
                this.safeSetState('bg_r', rgb.r);
                this.safeSetState('bg_g', rgb.g);
                this.safeSetState('bg_b', rgb.b);
            }
        }
    }

    // --- Вспомогательные методы (Хелперы) ---

    ensureState(id, common) {
        createState(id, common?.def ?? null, {
            name: common?.name ?? id,
            type: common?.type ?? 'mixed',
            role: common?.role ?? 'state',
            read: true,
            write: true,
        });
    }

    safeSetState(stateId, value) {
        const id = `${this.BASE}.${stateId}`.replace(/[^\w.\-]/g, '_');
        let v = this.normalizeProp(stateId, value);
        if (v !== null && typeof v === 'object') v = JSON.stringify(v);

        const meta = this.PROP_META[stateId] || {};
        const t = meta.type ?? (typeof v === 'boolean' ? 'boolean' : typeof v === 'number' ? 'number' : 'string');

        this.ensureState(id, { name: id, type: t, role: meta.role ?? 'state' });
        try {
            setState(id, v, true);
        } catch (e) {
            this.logError(`setState failed for ${id}: ${e.message}`);
        }
    }

    coerceValue(v) {
        if (!this.COERCE_NUMBERS) return v;
        if (typeof v === 'number') return v;
        if (typeof v === 'string') {
            const s = v.trim();
            if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
        }
        return v;
    }

    normalizeProp(stateId, value) {
        return this.BOOL_PROPS.has(stateId) ? this.normalizeBoolStrict(value) : value;
    }

    normalizeBoolStrict(v) {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'number') return v !== 0;
        if (typeof v === 'string') {
            const s = v.trim().toLowerCase();
            if (s === 'on' || s === 'true' || s === '1') return true;
            if (s === 'off' || s === 'false' || s === '0') return false;
        }
        return !!v;
    }

    boolToYeelightPower(v) {
        return this.normalizeBoolStrict(v) ? 'on' : 'off';
    }

    clampInt(v, min, max) {
        v = Number(v);
        if (!Number.isFinite(v)) return null;
        return Math.max(min, Math.min(max, Math.round(v)));
    }

    intToRgb(v) {
        v = Number(v);
        if (!Number.isFinite(v)) return null;
        return { r: (v >> 16) & 0xff, g: (v >> 8) & 0xff, b: v & 0xff };
    }

    rgbToInt(r, g, b) {
        return ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff);
    }

    // --- Обработка FLOW ---

    parseFlowParams(flowStr) {
        if (typeof flowStr !== 'string') return null;
        const parts = flowStr
            .split(',')
            .map(s => s.trim())
            .filter(s => s.length > 0);
        if (parts.length < 2) return null;
        const count = Number(parts[0]);
        const action = Number(parts[1]);
        const rest = parts.slice(2).map(Number);
        if (rest.some(x => !Number.isFinite(x))) return null;
        const steps = [];
        for (let i = 0; i + 3 < rest.length; i += 4) {
            steps.push({ duration: rest[i], mode: rest[i + 1], value: rest[i + 2], bright: rest[i + 3] });
        }
        return { count, action, steps };
    }

    parseFlowParamsForStartCf(flowStr) {
        if (typeof flowStr !== 'string') return null;
        const parts = flowStr
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
        if (parts.length < 2) return null;
        const rest = parts.slice(2);
        if (rest.length === 0 || rest.length % 4 !== 0) return null;
        return { count: Math.trunc(Number(parts[0])), action: Math.trunc(Number(parts[1])), expr: rest.join(',') };
    }

    writeFlowStep(index, step) {
        const base = `flow.step_${index + 1}`;
        if (!step) {
            this.safeSetState(`${base}.duration`, null);
            this.safeSetState(`${base}.mode`, null);
            this.safeSetState(`${base}.value`, null);
            this.safeSetState(`${base}.bright`, null);
            return;
        }
        this.safeSetState(`${base}.duration`, step.duration);
        this.safeSetState(`${base}.mode`, step.mode);
        this.safeSetState(`${base}.value`, step.value);
        this.safeSetState(`${base}.bright`, step.bright);
    }

    // --- Управление цветом по компонентам ---

    sendBgRgbFromComponents() {
        getState(`${this.BASE}.bg_r`, (e1, sr) => {
            getState(`${this.BASE}.bg_g`, (e2, sg) => {
                getState(`${this.BASE}.bg_b`, (e3, sb) => {
                    if (!sr || !sg || !sb) return;
                    const rgb = this.rgbToInt(sr.val, sg.val, sb.val);
                    this.sendYeelight('bg_set_rgb', [rgb, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS]);
                });
            });
        });
    }

    // --- Подписки и Кнопки ---

    initSubscriptions() {
        const pattern = new RegExp(`^${this.BASE.replace(/\./g, '\\.')}\\.[^\\.]+$`);
        this.logInfo(`initSubscriptions pattern=${pattern}`);
        on({ id: pattern, ack: false, change: 'ne' }, async obj => {
            //ack: false,
            const stateName = obj.id.slice(this.BASE.length + 1);
            this.logDebug(`On**** ${stateName}`);
            const builder = this.TX_MAP[stateName];
            if (!builder) return;
            this.logDebug(`On**** builder exists ${JSON.stringify(builder)}`);

            try {
                // --- КНОПКИ ---
                if (builder.isButton) {
                    if (obj.state.val === true) {
                        try {
                            builder.jsMethod && builder.jsMethod();
                        } finally {
                            setState(obj.id, false, true);
                        }
                    }
                    return;
                }

                const cmd = await builder(obj.state.val);
                if (!cmd) return;
                if (cmd.method) this.sendYeelight(cmd.method, cmd.params);
                else if (cmd.jsMethod) cmd.jsMethod();
            } catch (e) {
                this.logWarn(`Subscription error for ${stateName}: ${e.message}`);
            }
        });
    }

    /**
     * Sends a power command to the Yeelight device.
     *
     * @param {'on'|'off'|boolean|0|1|string} power Power state.
     * @param {number|null} [mode=null] Optional power mode:
     *        0=normal, 1=CT, 2=RGB, 3=HSV, 4=flow, 5=night.
     * @param {string} [effect=YEELIGHT_EFFECT] Transition effect.
     * @param {number} [duration=YEELIGHT_DURATION_MS] Transition duration (ms).
     */
    yeelightSetPower(power, mode = null, effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        const params = [this.boolToYeelightPower(power), effect, duration];
        if (mode !== null) params.push(this.clampInt(mode, 0, 5));
        this.sendYeelight('set_power', params);
    }

    /**
     * Sends a background light power command to the Yeelight device.
     *
     * @param {'on'|'off'|boolean|0|1|string} power
     *        Desired background power state. Any truthy value is treated as "on",
     *        falsy value as "off".
     *
     * @param {string} [effect=YEELIGHT_EFFECT]
     *        Transition effect. Typically "smooth" or "sudden".
     *
     * @param {number} [duration=YEELIGHT_DURATION_MS]
     *        Transition duration in milliseconds. Ignored if effect is "sudden".
     */
    yeelightSetBgPower(power, effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        this.sendYeelight('bg_set_power', [this.boolToYeelightPower(power), effect, duration]);
    }

    // Convenience helpers (readable names)
    yeelightOff() {
        return this.yeelightSetPower('off');
    }
    yeelightOnNormal() {
        return this.yeelightSetPower('on', 0);
    }
    yeelightOnCT() {
        return this.yeelightSetPower('on', 1);
    }
    yeelightOnRGB() {
        return this.yeelightSetPower('on', 2);
    }
    yeelightOnHSV() {
        return this.yeelightSetPower('on', 3);
    }
    yeelightOnFlow() {
        return this.yeelightSetPower('on', 4);
    }
    yeelightOnNight() {
        return this.yeelightSetPower('on', 5);
    }

    yeelightBgOn(effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        this.yeelightSetBgPower('on', effect, duration);
    }

    yeelightBgOff(effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        this.yeelightSetBgPower('off', effect, duration);
    }

    ensureButton(id, name) {
        this.ensureState(id, { name, type: 'boolean', role: 'button.mode', read: false, write: true, def: false });
    }

    initButtons() {
        Object.entries(this.TX_MAP).forEach(([key, cfg]) => {
            if (!cfg || !cfg.isButton) return;
            const id = `${this.BASE}.${key}`;
            this.ensureButton(id, cfg.title);
            setState(id, false, true); // ack=true
        });
    }

    destroy() {
        this.yNet.destroy();
    }
}

if (typeof module !== 'undefined') {
    module.exports = YeelightDevice;
}
