// YeelightDetect.js
// Discovers Yeelight devices on the local network via SSDP multicast.
// Returns structured device info including parsed capability flags.

const dgram = require('dgram');

function yeelightDiscover(timeoutMs = 3000) {
    return new Promise(resolve => {
        const sock = dgram.createSocket('udp4');
        const msg =
            'M-SEARCH * HTTP/1.1\r\n' +
            'HOST: 239.255.255.250:1982\r\n' +
            'MAN: "ssdp:discover"\r\n' +
            'ST: wifi_bulb\r\n' +
            '\r\n';

        const results = [];

        sock.on('message', (buf, rinfo) => {
            const text = buf.toString('utf8');
            try {
                // Use capabilities parser if available (local mode)
                const parser = typeof parseDiscoveryText === 'function'
                    ? parseDiscoveryText
                    : require('./YeelightCapabilities.js').parseDiscoveryText;
                const info = parser(text);
                if (info.ip) results.push(info);
            } catch (e) {
                // Fallback: raw result (ioBroker without capabilities module)
                results.push({ from: `${rinfo.address}:${rinfo.port}`, text });
            }
        });

        sock.bind(() => {
            sock.setBroadcast(true);
            sock.setMulticastTTL(128);
            sock.send(Buffer.from(msg, 'utf8'), 1982, '239.255.255.250');
        });

        setTimeout(() => {
            sock.close();
            resolve(results);
        }, timeoutMs);
    });
}

// ─── Standalone run (ioBroker compat) ────────────────────────────────────────
if (typeof module === 'undefined' || require.main === module) {
    yeelightDiscover().then(res => {
        const _log = typeof log === 'function' ? log : console.log;
        _log(`[Yeelight DISCOVERY] responses=${res.length}`, 'info');
        res.forEach(r => {
            if (r.model) {
                _log(`[Yeelight DISCOVERY] ${r.ip}:${r.port}  model=${r.model}  id=${r.id}  name="${r.name}"`, 'info');
                _log(`[Yeelight DISCOVERY] caps: ${JSON.stringify(r.caps)}`, 'info');
            } else {
                _log(`[Yeelight DISCOVERY] ${r.from}\n${r.text}`, 'info');
            }
        });
    });
}

if (typeof module !== 'undefined') {
    module.exports = { yeelightDiscover };
}
