"""Lay out the chosen home screen for Android TV, with Samsung-only parts taken out."""
from pathlib import Path
import shutil
import sys
import zipfile

# A console that says its name goes first on the home screen, once. Removing or renaming it is respected.
NOTICE = '''  function noticeDevices() {
    FrameDevice.sources(function (err, list) {
      (list || []).forEach(function (s) {
        var key = String(s.number), mark = KEY + '.hdmi-' + key, id, c, devices = {};
        try { if (!s.connected || !s.device || localStorage.getItem(mark) === s.device) return; } catch (e) { return; }
        Object.keys(DEVICES).forEach(function (k) { devices[k] = DEVICES[k]; });
        devices[key] = devices[key] || s.device;
        DEVICES = devices; id = inputApp(s.number).id;
        c = next([id].concat(without(S.c.home, id)).slice(0, CAP), S.c.recent.slice());
        c.devices = devices;
        if (c.home.indexOf(c.lastApp) < 0) c.lastApp = id;
        if (!write(c, 'Device found')) return;
        try { localStorage.setItem(mark, s.device); } catch (e) { /* Tried again next time. */ }
        S.selIdx = S.c.home.indexOf(S.sel);
        norm(); render();
      });
    });
  }
  window.tvPlugged = noticeDevices;
'''

EDITS = [
    ('if (window.tizen) refreshCatalog();', 'refreshCatalog(); noticeDevices();'),
    ('  function refreshCatalog() {\n', NOTICE + '  function refreshCatalog() {\n'),
    ("function utils() { return ['art', 'apps', 'settings', 'inputs']; }", "function utils() { return ['apps', 'settings', 'inputs']; }"),
    ("{ key: 'samsung', label: 'Samsung',", "{ key: 'samsung', label: 'TV',"),
    ("samsung: 'Samsung', inputs:", "samsung: 'TV', inputs:"),
    ("(t.fromHome ? 'Home' : 'Samsung')", "(t.fromHome ? 'Home' : 'TV')"),
    ("      { action: 'samsung.home', label: 'Samsung Home', description: 'Open Samsung’s Home screen' },\n", ''),
    # This is the Home screen here, so there is nothing to leave it for.
    ("title: 'Leave Home?', line: 'Open Samsung Home?'", "title: 'TV settings', line: 'Open TV settings?'"),
    ("['samsung', 'Samsung Home']]", "['samsung', 'Open']]"),
]


def main(root, out):
    sys.path.insert(0, str(root / 'scripts'))
    from font_assets import write_widget_archive
    archive = out.with_suffix('.zip')
    out.parent.mkdir(parents=True, exist_ok=True)
    write_widget_archive(archive, root=root)
    shutil.rmtree(out, ignore_errors=True)
    with zipfile.ZipFile(archive) as files:
        files.extractall(out)
    archive.unlink()
    (out / 'config.xml').unlink()
    shutil.copyfile(Path(__file__).with_name('device.js'), out / 'device.js')
    text = (out / 'main.js').read_text()
    for old, new in EDITS:
        if text.count(old) != 1:
            raise ValueError('CleanFrame changed: ' + old.strip())
        text = text.replace(old, new)
    (out / 'main.js').write_text(text)


if __name__ == '__main__':
    try:
        main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        raise SystemExit(str(error)) from None
