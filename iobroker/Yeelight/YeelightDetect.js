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
            const s = buf.toString('utf8');
            results.push({ from: `${rinfo.address}:${rinfo.port}`, text: s });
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

yeelightDiscover().then(res => {
    log(`[Yeelight DISCOVERY] responses=${res.length}`, 'info');
    res.forEach(r => log(`[Yeelight DISCOVERY] ${r.from}\n${r.text}`, 'info'));
});
