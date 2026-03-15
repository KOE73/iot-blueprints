const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * Ищет Chrome и запускает его в режиме отдельного окна с временным профилем.
 * @param {string} url Ссылка для открытия
 */
function launchChrome(url) {
    const chromePaths = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    ];

    const chromePath = chromePaths.find(p => {
        try { fs.accessSync(p); return true; } catch { return false; }
    });

    if (!chromePath) {
        console.warn(`[Browser] Chrome not found — please open ${url} manually`);
        return;
    }

    // Создаем временный профиль в папке temp, чтобы не конфликтовать с основным Chrome
    const profileDir = path.join(os.tmpdir(), 'yeelight-debug-chrome-profile');
    
    spawn(chromePath, [
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        url,
    ], { 
        detached: true, 
        stdio: 'ignore' 
    }).unref();

    console.log(`[Browser] Chrome launched: ${url}`);
}

module.exports = { launchChrome };
