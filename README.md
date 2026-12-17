# tv-mod

One Command Code command that helps you make your own Samsung Frame TV home screen.

## Install

```sh
cmd mods add -g aliarain/tv-mod
```

## Use

```text
/tv dark background, only Netflix and YouTube
```

It downloads [CleanFrame](https://github.com/nthnclrk/CleanFrame) v0.9.0 to `~/cleanframe-tv`, opens a preview in your browser, makes your change, then offers to walk you through putting it on your TV. You don't need a TV to try the preview.

Needs macOS or Linux, git, Node and Python 3.10+.

It starts in the List layout with extra motion: rows arrive one after another, the selected app springs forward, and the rest shrink and fade with distance. The motion lives in `list.css` and turns off when the device asks for reduced motion.

Command Code asks before it touches files outside your current folder. Run `cmd` inside `~/cleanframe-tv` after the first time to avoid that.

## Limits

- Samsung TVs with Tizen 5.0 or newer only.
- It does not take over the TV's Home button. You open the app from your TV's app list.
- Installing on a TV needs your own Samsung account and certificates, and is at your own risk.

CleanFrame is by Nathan Clark (MIT code; its photos, fonts and logos have their own terms). This mod downloads it and does not include any of it.
