/* Takes the place of CleanFrame's device.js on Android TV and Google TV. */
(function () {
  'use strict';
  var tv = window.AndroidTv;
  var BRANDS = {
    'com.stremio.one': 'stremio', 'com.netflix.ninja': 'netflix', 'com.disney.disneyplus': 'disneyplus',
    'com.google.android.youtube.tv': 'youtube', 'com.apple.atve.androidtv.appletv': 'appletv',
    'com.amazon.amazonvideo.livingroom': 'primevideo', 'com.apple.android.music': 'applemusic',
    'com.spotify.tv.android': 'spotify', 'com.tubitv': 'tubi', 'com.wbd.stream': 'hbomax'
  };
  // Names devices give over HDMI, and CleanFrame's own name for each kind.
  var DEVICES = [[/play ?station|\bps ?[345]\b/i, 'playstation'], [/xbox/i, 'xbox'], [/nintendo|switch/i, 'switch'],
    [/apple ?tv/i, 'appletv'], [/blu-?ray/i, 'disc'], [/chromecast|fire ?tv|roku/i, 'stick'], [/sound ?bar/i, 'soundbar']];
  var ORDER = Object.keys(BRANDS);
  function answer(done, problem) { done(problem ? { message: problem } : null); }
  function launchApp(id, done) { answer(done, tv.launch(id)); }
  function launch(brand, done) { launchApp(ORDER.filter(function (id) { return BRANDS[id] === brand; })[0] || '', done); }
  function settings(done) { answer(done, tv.settings()); }
  function apps(done) {
    var list;
    try { list = JSON.parse(tv.apps()); } catch (err) { done({ message: 'Could not read installed apps.' }); return; }
    done(null, list.map(function (a) {
      return { appId: a.id, name: a.name, brand: BRANDS[a.id] || '', icon: '/icon/' + a.id, rank: BRANDS[a.id] ? ORDER.indexOf(a.id) : a.system ? 30 : 20 };
    }).sort(function (a, b) { return a.rank - b.rank || a.name.localeCompare(b.name); }));
  }
  function sources(done) {
    var list;
    try { list = JSON.parse(tv.inputs()); } catch (err) { done({ message: 'Could not read the HDMI inputs.' }); return; }
    done(null, list.map(function (port, i) {
      var found = DEVICES.filter(function (d) { return d[0].test(port.name); })[0];
      return { number: i + 1, name: 'HDMI ' + (i + 1), connected: port.connected, active: false, device: found ? found[1] : '' };
    }));
  }
  function setSource(port, done) { answer(done, tv.input(port)); }
  window.FrameDevice = {
    launch: launch, launchApp: launchApp, settings: settings, apps: apps, sources: sources, setSource: setSource,
    art: settings, home: settings, cancelSource: function () {}
  };
  window.tvKey = function (code, isDown, isRepeat) {
    var event = new Event(isDown ? 'keydown' : 'keyup', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'keyCode', { value: code });
    Object.defineProperty(event, 'repeat', { value: isRepeat });
    (document.activeElement || document.body).dispatchEvent(event);
  };
}());
