// De wedstrijd-pc is op het clubnetwerk bereikbaar via http://<adres>:17890. Android blokkeert http
// standaard in een geïnstalleerde app; alleen ontwikkelversies laten het toe. "usesCleartextTraffic" in
// app.json wordt door Expo genegeerd, dus zetten we het hier in het manifest.
// De cloudverbinding blijft https: lib/transport.js weigert daar een http-adres.
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

module.exports = function withLanHttp(config) {
  return withAndroidManifest(config, (mod) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults).$['android:usesCleartextTraffic'] = 'true';
    return mod;
  });
};
