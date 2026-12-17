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

1. It downloads [CleanFrame](https://github.com/nthnclrk/CleanFrame) v0.9.0 to `~/cleanframe-tv`. This can take a few minutes the first time.
2. Your browser opens a page with all six designs, live. Open one to try it with the arrow keys.
3. Pick a design in Command Code. Type `/tv` again any time to switch.
4. Command Code makes the changes you asked for, then offers to walk you through putting it on your TV.

You don't need a TV to try the designs. Needs macOS or Linux, git, Node and Python 3.10+.

## Designs

| Design | Look |
| --- | --- |
| Drift | List over a misty coast; the selected app springs forward |
| Marquee | List of huge outlined names; the selected logo and name fill with orange |
| Paper | Light, numbered list in a book typeface |
| Ember | Dark list with a warm glow that follows your selection |
| Museum | Framed Red Fuji print with one row of icons |
| Aurora | Glass dock under the northern lights |

Each design keeps its own saved settings, including the apps you add or reorder on screen. To add one, add an entry to `designs.ts` and its styles to `designs.css`. Motion turns off when the device asks for reduced motion.

Command Code asks before it touches files outside your current folder. Run `cmd` inside `~/cleanframe-tv` after the first time to avoid that.

## Limits

- Samsung TVs with Tizen 5.0 or newer only.
- It does not take over the TV's Home button. You open the app from your TV's app list.
- Installing on a TV needs your own Samsung account and certificates, and is at your own risk.

CleanFrame is by Nathan Clark (MIT code; its photos, fonts and logos have their own terms). This mod downloads it and does not include any of it.
