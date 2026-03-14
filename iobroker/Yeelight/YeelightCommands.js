/**
 * TX_MAP factory for YeelightDevice.
 * Returns a command map bound to the device instance.
 *
 * Each entry is either:
 *   - A button descriptor:  { title, isButton: true, jsMethod }
 *   - A value handler:      (val) => { method, params } | { jsMethod } | null
 *
 * @param {object} d - YeelightDevice instance
 * @returns {object} TX_MAP
 */
function buildTxMap(d) {
    return {
        // --- Кнопки ---
        ON_CT:     { title: 'ON_CT',    isButton: true, jsMethod: () => d.yeelightOnCT() },
        ON_NORMAL: { title: 'ON_NORMAL',isButton: true, jsMethod: () => d.yeelightOnNormal() },
        ON_RGB:    { title: 'ON_RGB',   isButton: true, jsMethod: () => d.yeelightOnRGB() },
        ON_HSV:    { title: 'ON_HSV',   isButton: true, jsMethod: () => d.yeelightOnHSV() },
        ON_FLOW:   { title: 'ON_FLOW',  isButton: true, jsMethod: () => d.yeelightOnFlow() },
        ON_NIGHT:  { title: 'ON_NIGHT', isButton: true, jsMethod: () => d.yeelightOnNight() },
        OFF:       { title: 'OFF',      isButton: true, jsMethod: () => d.yeelightOff() },
        ON_BG:     { title: 'ON_CT',    isButton: true, jsMethod: () => d.yeelightBgOn() },
        OFF_BG:    { title: 'OFF_CT',   isButton: true, jsMethod: () => d.yeelightBgOff() },

        // --- Значения ---
        power: val => ({
            method: 'set_power',
            params: [d.boolToYeelightPower(val), d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS],
        }),

        bright: val => {
            const v = d.clampInt(val, 1, 100);
            return v === null ? null : { method: 'set_bright', params: [v, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        bg_bright: val => {
            const v = d.clampInt(val, 1, 100);
            return v === null ? null : { method: 'bg_set_bright', params: [v, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        ct: val => {
            const v = d.clampInt(val, 2700, 6500);
            return v === null ? null : { method: 'set_ct_abx', params: [v, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        active_mode: val => {
            const v = d.clampInt(val, 0, 1);
            return v === null ? null : {
                method: 'set_power',
                params: ['on', d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS, v === 1 ? 5 : 0],
            };
        },

        flow_params: val => {
            if (!val || val === '0' || val === false) {
                d.sendYeelight('stop_cf', []);
                return null;
            }
            const parsed = d.parseFlowParamsForStartCf(val);
            return parsed ? { method: 'start_cf', params: [parsed.count, parsed.action, parsed.expr] } : null;
        },

        bg_rgb: val => {
            const v = d.clampInt(val, 0, 16777215);
            return v === null ? null : { method: 'bg_set_rgb', params: [v, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        bg_hue: async val => {
            const hue = d.clampInt(val, 0, 359);
            const st = await getStateAsync(`${d.BASE}.bg_sat`);
            const sat = st?.val !== null ? d.clampInt(st.val, 0, 100) : 100;
            return { method: 'bg_set_hsv', params: [hue, sat, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        bg_sat: async val => {
            const sat = d.clampInt(val, 0, 100);
            const hState = await getStateAsync(`${d.BASE}.bg_hue`);
            const hue = hState?.val !== null ? d.clampInt(hState.val, 0, 359) : 0;
            return { method: 'bg_set_hsv', params: [hue, sat, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        hue: async val => {
            const hue = d.clampInt(val, 0, 359);
            const satState = await getStateAsync(`${d.BASE}.sat`);
            const sat = satState?.val !== null ? d.clampInt(satState.val, 0, 100) : d.HSV_DEFAULT_SAT;
            return { method: 'set_hsv', params: [hue, sat, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        sat: async val => {
            const sat = d.clampInt(val, 0, 100);
            const hueState = await getStateAsync(`${d.BASE}.hue`);
            const hue = hueState?.val !== null ? d.clampInt(hueState.val, 0, 359) : d.HSV_DEFAULT_HUE;
            return { method: 'set_hsv', params: [hue, sat, d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS] };
        },

        bg_ct: val => ({
            method: 'bg_set_ct_abx',
            params: [d.clampInt(val, 2700, 6500), d.YEELIGHT_EFFECT, d.YEELIGHT_DURATION_MS],
        }),

        name: val => (val ? { method: 'set_name', params: [String(val)] } : null),

        bg_r: () => ({ jsMethod: () => d.sendBgRgbFromComponents() }),
        bg_g: () => ({ jsMethod: () => d.sendBgRgbFromComponents() }),
        bg_b: () => ({ jsMethod: () => d.sendBgRgbFromComponents() }),
    };
}

if (typeof module !== 'undefined') {
    module.exports = { buildTxMap };
}
