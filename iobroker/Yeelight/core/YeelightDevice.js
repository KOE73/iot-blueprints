// JavaScript source code
/**
 * Класс управления устройством Yeelight для ioBroker.
 * Оркестрирует сетевой слой, парсинг состояний и отправку команд.
 *
 * Зависимости (загружаются в global scope ioBroker или через require):
 *   - YeelightNet        (YeelightNet.js)
 *   - buildTxMap         (YeelightCommands.js)
 *   - parseFlowParams, parseFlowParamsForStartCf  (YeelightFlowParser.js)
 *   - clampInt, intToRgb, rgbToInt, normalizeBoolStrict,
 *     boolToYeelightPower, coerceValue             (YeelightUtils.js)
 */
class YeelightDevice {
    constructor(host, baseName, port = 55443) {
        // --- Настройки ---
        this.HOST = host;
        this.PORT = port;
        this.BASE = baseName;

        this.YEELIGHT_EFFECT = 'smooth';
        this.YEELIGHT_DURATION_MS = 300;
        this.HSV_DEFAULT_SAT = 100;
        this.HSV_DEFAULT_HUE = 0;
        this.LOG_RAW = true;
        this.COERCE_NUMBERS = true;

        // --- Incremental control config ---
        // wrap: true = циклический (hue 359+1→0), false = clamp (bright 100+1→100)
        // companion: для HSV — при изменении hue нужно знать sat и наоборот
        this.INCREMENTS = {
            bright:    { step: 10,  min: 1,    max: 100,  wrap: false, method: 'set_bright' },
            ct:        { step: 200, min: 2700, max: 6500, wrap: false, method: 'set_ct_abx' },
            hue:       { step: 30,  min: 0,    max: 359,  wrap: true,  method: 'set_hsv', companion: 'sat', companionDefault: 100, companionMin: 0, companionMax: 100 },
            sat:       { step: 10,  min: 0,    max: 100,  wrap: false, method: 'set_hsv', companion: 'hue', companionDefault: 0,   companionMin: 0, companionMax: 359, companionFirst: true },
            bg_bright: { step: 10,  min: 1,    max: 100,  wrap: false, method: 'bg_set_bright' },
        };

        this.cmdId = 1;
        this.lastFlowStepsCount = 0;

        // --- Capabilities from discovery (YeelightCapabilities.js) ---
        // global.discoveredDevices is populated by panel-server.js before Run.js is loaded.
        // In ioBroker (no discovery) caps = {} → all commands / all props included.
        const _disc = (typeof global !== 'undefined' && global.discoveredDevices) ? global.discoveredDevices[host] : null;
        this.caps  = (_disc && _disc.caps) || {};
        this.model = (_disc && _disc.model) || '';
        if (_disc) this.logInfo(`Model: ${this.model}  caps: ${JSON.stringify(this.caps)}`);

        // --- Dynamic GET_PROP_KEYS based on caps ---
        this.GET_PROP_KEYS = this._buildGetPropKeys();

        this.BOOL_PROPS = new Set(['power', 'main_power', 'bg_power']);

        this.PROP_META = {
            power:        { type: 'boolean', role: 'switch' },
            main_power:   { type: 'boolean', role: 'switch' },
            bg_power:     { type: 'boolean', role: 'switch' },
            active_mode:  { type: 'number',  role: 'state' },
            bright:       { type: 'number',  role: 'level.dimmer' },
            active_bright:{ type: 'number',  role: 'level.dimmer' },
            ct:           { type: 'number',  role: 'level.color.temperature' },
            bg_bright:    { type: 'number',  role: 'level.dimmer' },
            bg_ct:        { type: 'number',  role: 'level.color.temperature' },
            bg_lmode:     { type: 'number',  role: 'state' },
            nl_br:        { type: 'number',  role: 'level.dimmer' },
            name:         { type: 'string',  role: 'info.name' },
            
            delayoff:     { type: 'number',  role: 'level.timer' },
            music_on:     { type: 'boolean', role: 'switch' },
            scene:        { type: 'string',  role: 'text' },
            adjust_bright:{ type: 'number',  role: 'state' },
            adjust_ct:    { type: 'number',  role: 'state' },
            adjust_color: { type: 'number',  role: 'state' },
            bg_adjust_bright:{ type: 'number', role: 'state' },
            bg_adjust_ct:    { type: 'number', role: 'state' },
            bg_adjust_color: { type: 'number', role: 'state' },
        };

        // --- Filtered command map (YeelightCommands.js) ---
        this.TX_MAP = buildTxMap(this, this.caps);

        this.logInfo('Init net');
        this.yNet = new YeelightNet(this.HOST, this.PORT, {
            onLine:   line           => this.handleLine(line),
            onStatus: (status, msg) => this.onNetStatus(status, msg),
            interval: 150,
        });

        this.logInfo('Init all');
        this.init();
    }

    /** Build the list of properties to fetch via get_prop based on what the lamp supports. */
    _buildGetPropKeys() {
        const caps = this.caps;
        const all  = !caps || Object.keys(caps).length === 0;
        const keys = ['power', 'bright', 'active_mode', 'name'];
        if (all || caps.hasCT)    keys.push('ct');
        if (all || caps.hasHSV)   keys.push('hue', 'sat');
        if (all || caps.hasBG)    keys.push('bg_power', 'bg_bright', 'bg_lmode');
        if (all || caps.hasBGRGB) keys.push('bg_rgb');
        if (all || caps.hasBGCT)  keys.push('bg_ct');
        // nl_br (nightlight brightness) - include if flow/night supported or all
        if (all || caps.hasFlow)  keys.push('nl_br');
        if (all || caps.hasCron)  keys.push('delayoff');
        if (all || caps.hasMusic) keys.push('music_on');
        return keys;
    }

    // -------------------------------------------------------------------------
    // Инициализация
    // -------------------------------------------------------------------------

    init() {
        this.ensureState(`${this.BASE}._connected`,  { name: 'connected',   type: 'number' });
        this.ensureState(`${this.BASE}._last_error`, { name: 'last_error',  type: 'string' });
        this.logDebug('initButtons...');
        this.initButtons();
        this.logDebug('initSubscriptions...');
        this.initSubscriptions();
        this.logDebug('yNet.connect...');
        this.yNet.connect();
    }

    destroy() {
        this.yNet.destroy();
    }

    // -------------------------------------------------------------------------
    // Сеть
    // -------------------------------------------------------------------------

    onNetStatus(status, msg) {
        this.logInfo(`onNetStatus status=${status} msg=${msg}`);
        this.safeSetState('_connected', status);
        if (status === 1) {
            this.syncYeelightProps();
            this.safeSetState('_last_error', 'OK');
        } else {
            this.safeSetState('_last_error', msg);
        }
    }

    syncYeelightProps() {
        this.logDebug('Syncing props. send get_prop...');
        this.sendYeelight('get_prop', this.GET_PROP_KEYS);
    }

    sendYeelight(method, params) {
        return this.yNet.send(method, params, this.cmdId++);
    }

    // -------------------------------------------------------------------------
    // Приём и парсинг
    // -------------------------------------------------------------------------

    handleLine(line) {
        const raw = line.trim();
        if (!raw) return;
        this.logDebug(`RAW ${raw}`);

        let msg;
        try { msg = JSON.parse(raw); } catch (e) { return; }

        if (this.tryParseGetPropResult(msg)) return;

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
            const parsed = parseFlowParams(v);
            if (parsed) {
                this.safeSetState('flow.count',      parsed.count);
                this.safeSetState('flow.action',     parsed.action);
                this.safeSetState('flow.steps_json', parsed.steps);
                this.safeSetState('flow.parse_error', null);
                const newCount = parsed.steps.length;
                for (let i = 0; i < newCount; i++)                  this.writeFlowStep(i, parsed.steps[i]);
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
            const rgb = intToRgb(v);
            if (rgb) {
                this.safeSetState('bg_r', rgb.r);
                this.safeSetState('bg_g', rgb.g);
                this.safeSetState('bg_b', rgb.b);
            }
        }
    }

    // -------------------------------------------------------------------------
    // ioBroker state helpers
    // -------------------------------------------------------------------------

    ensureState(id, common) {
        createState(id, common?.def ?? null, {
            name:  common?.name  ?? id,
            type:  common?.type  ?? 'mixed',
            role:  common?.role  ?? 'state',
            read:  true,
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

    // -------------------------------------------------------------------------
    // Утилиты — делегируем в YeelightUtils.js
    // -------------------------------------------------------------------------

    coerceValue(v)              { return this.COERCE_NUMBERS ? coerceValue(v) : v; }
    normalizeProp(stateId, v)   { return this.BOOL_PROPS.has(stateId) ? normalizeBoolStrict(v) : v; }
    clampInt(v, min, max)       { return clampInt(v, min, max); }
    boolToYeelightPower(v)      { return boolToYeelightPower(v); }

    // Delegated from YeelightFlowParser.js
    parseFlowParamsForStartCf(v) { return parseFlowParamsForStartCf(v); }

    // -------------------------------------------------------------------------
    // Flow steps — запись в ioBroker
    // -------------------------------------------------------------------------

    writeFlowStep(index, step) {
        const base = `flow.step_${index + 1}`;
        if (!step) {
            ['duration', 'mode', 'value', 'bright'].forEach(k => this.safeSetState(`${base}.${k}`, null));
            return;
        }
        this.safeSetState(`${base}.duration`, step.duration);
        this.safeSetState(`${base}.mode`,     step.mode);
        this.safeSetState(`${base}.value`,    step.value);
        this.safeSetState(`${base}.bright`,   step.bright);
    }

    // -------------------------------------------------------------------------
    // RGB по компонентам
    // -------------------------------------------------------------------------

    sendBgRgbFromComponents() {
        getState(`${this.BASE}.bg_r`, (e1, sr) => {
            getState(`${this.BASE}.bg_g`, (e2, sg) => {
                getState(`${this.BASE}.bg_b`, (e3, sb) => {
                    if (!sr || !sg || !sb) return;
                    this.sendYeelight('bg_set_rgb', [rgbToInt(sr.val, sg.val, sb.val), this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS]);
                });
            });
        });
    }

    // -------------------------------------------------------------------------
    // Подписки и кнопки
    // -------------------------------------------------------------------------

    initSubscriptions() {
        const pattern = new RegExp(`^${this.BASE.replace(/\./g, '\\.')}\\.[^\\.]+$`);
        this.logInfo(`initSubscriptions pattern=${pattern}`);
        on({ id: pattern, ack: false, change: 'ne' }, async obj => {
            const stateName = obj.id.slice(this.BASE.length + 1);
            this.logDebug(`On**** ${stateName}`);
            const builder = this.TX_MAP[stateName];
            if (!builder) return;
            this.logDebug(`On**** builder exists ${JSON.stringify(builder)}`);

            try {
                if (builder.isButton) {
                    if (obj.state.val === true) {
                        try { builder.jsMethod && builder.jsMethod(); }
                        finally { setState(obj.id, false, true); }
                    }
                    return;
                }
                const cmd = await builder(obj.state.val);
                if (!cmd) return;
                if (cmd.method)   this.sendYeelight(cmd.method, cmd.params);
                else if (cmd.jsMethod) cmd.jsMethod();
            } catch (e) {
                this.logWarn(`Subscription error for ${stateName}: ${e.message}`);
            }
        });
    }

    initButtons() {
        Object.entries(this.TX_MAP).forEach(([key, cfg]) => {
            if (!cfg || !cfg.isButton) return;
            const id = `${this.BASE}.${key}`;
            this.ensureState(id, { name: cfg.title, type: 'boolean', role: 'button.mode', read: false, write: true, def: false });
            setState(id, false, true);
        });
    }

    // -------------------------------------------------------------------------
    // Команды питания
    // -------------------------------------------------------------------------

    /**
     * @param {'on'|'off'|boolean|0|1} power
     * @param {number|null} [mode]  0=normal,1=CT,2=RGB,3=HSV,4=flow,5=night
     */
    yeelightSetPower(power, mode = null, effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        const params = [boolToYeelightPower(power), effect, duration];
        if (mode !== null) params.push(clampInt(mode, 0, 5));
        this.sendYeelight('set_power', params);
    }

    yeelightSetBgPower(power, effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) {
        this.sendYeelight('bg_set_power', [boolToYeelightPower(power), effect, duration]);
    }

    yeelightOff()     { return this.yeelightSetPower('off'); }
    yeelightOnNormal(){ return this.yeelightSetPower('on', 0); }
    yeelightOnCT()    { return this.yeelightSetPower('on', 1); }
    yeelightOnRGB()   { return this.yeelightSetPower('on', 2); }
    yeelightOnHSV()   { return this.yeelightSetPower('on', 3); }
    yeelightOnFlow()  { return this.yeelightSetPower('on', 4); }
    yeelightOnNight() { return this.yeelightSetPower('on', 5); }

    yeelightToggle()     { this.sendYeelight('toggle', []); }
    yeelightDevToggle()  { this.sendYeelight('dev_toggle', []); }
    yeelightSetDefault() { this.sendYeelight('set_default', []); }

    yeelightBgOn(effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS)  { this.yeelightSetBgPower('on',  effect, duration); }
    yeelightBgOff(effect = this.YEELIGHT_EFFECT, duration = this.YEELIGHT_DURATION_MS) { this.yeelightSetBgPower('off', effect, duration); }

    yeelightBgToggle()     { this.sendYeelight('bg_toggle', []); }
    yeelightBgSetDefault() { this.sendYeelight('bg_set_default', []); }

    // -------------------------------------------------------------------------
    // Инкрементальное управление (adjustProp)
    // -------------------------------------------------------------------------

    /**
     * Универсальный инкремент/декремент любого свойства из this.INCREMENTS.
     * @param {string} prop       — имя свойства ('bright', 'hue', 'ct', ...)
     * @param {number} direction  — +1 (увеличить) или -1 (уменьшить)
     */
    async adjustProp(prop, direction) {
        const cfg = this.INCREMENTS[prop];
        if (!cfg) { this.logWarn(`adjustProp: unknown prop "${prop}"`); return; }

        const state = await getStateAsync(`${this.BASE}.${prop}`);
        let current = (state?.val !== null && state?.val !== undefined) ? Number(state.val) : cfg.min;
        let next = current + cfg.step * direction;

        if (cfg.wrap) {
            const range = cfg.max - cfg.min + 1;
            next = ((next - cfg.min) % range + range) % range + cfg.min;
        } else {
            next = clampInt(next, cfg.min, cfg.max);
        }
        if (next === null) return;

        // Для HSV: нужно читать companion-значение (sat при изменении hue и наоборот)
        if (cfg.companion) {
            const compState = await getStateAsync(`${this.BASE}.${cfg.companion}`);
            const comp = compState?.val !== null ? clampInt(compState.val, cfg.companionMin, cfg.companionMax) : cfg.companionDefault;
            if (cfg.companionFirst) {
                // sat изменяется — params: [hue, sat, effect, duration]
                this.sendYeelight(cfg.method, [comp, next, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS]);
            } else {
                // hue изменяется — params: [hue, sat, effect, duration]
                this.sendYeelight(cfg.method, [next, comp, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS]);
            }
        } else {
            this.sendYeelight(cfg.method, [next, this.YEELIGHT_EFFECT, this.YEELIGHT_DURATION_MS]);
        }

        this.logDebug(`adjustProp ${prop} ${direction > 0 ? '+' : ''}${cfg.step}: ${current} → ${next}`);
    }

    // -------------------------------------------------------------------------
    // Логирование
    // -------------------------------------------------------------------------

    logDebug(msg) { if (this.LOG_RAW) log(`[YeelightDevice ${this.HOST}] ${msg}`, 'info'); }
    logInfo(msg)  { log(`[YeelightDevice ${this.HOST}] ${msg}`, 'info'); }
    logWarn(msg)  { log(`[YeelightDevice ${this.HOST}] ${msg}`, 'warn'); }
    logError(msg) { log(`[YeelightDevice ${this.HOST}] ${msg}`, 'error'); }
}

if (typeof module !== 'undefined') {
    module.exports = YeelightDevice;
}
