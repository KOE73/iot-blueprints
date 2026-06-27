call npm pack
move /Y "iobroker.yeelight-lan-direct-*.tgz" V:\www\iob\

::tar -czvf Yeelight.tar.gz admin core main.js io-package.json package.json
::tar -czvf Yeelight.tar.gz admin core panel docs main.js io-package.json package.json

