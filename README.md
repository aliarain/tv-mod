# tv-mod: custom home screens for Samsung The Frame TV

Replace the cluttered Samsung Smart Hub look with a clean home screen of your own. `tv-mod` is a [Command Code](https://commandcode.ai) mod: type `/tv`, pick one of six designs, and your coding agent customises it and walks you through putting it on your Samsung Frame (Tizen) TV.

<a href="https://github.com/aliarain/tv-mod/raw/main/images/tv-mod.mp4"><img src="images/tv-mod.gif" width="100%" alt="Typing /tv on a framed Samsung TV, then six custom home screens one after another"></a>

[Download the 15-second film with sound](https://github.com/aliarain/tv-mod/raw/main/images/tv-mod.mp4) (3 MB)

## Six TV home screen designs

| | |
| --- | --- |
| ![Marquee: dark Samsung TV launcher with large outlined app names and the selected app in orange](images/marquee.jpg) **Marquee**: huge outlined names; the selected logo and name fill with orange | ![Paper: light, minimal TV home screen with a numbered list of apps in a serif typeface](images/paper.jpg) **Paper**: a light, numbered list in a book typeface |
| ![Ember: dark TV home screen with a warm glow behind the selected app](images/ember.jpg) **Ember**: a warm glow follows your selection | ![Museum: Samsung Frame home screen with Hokusai's Red Fuji in a paper-coloured frame](images/museum.jpg) **Museum**: a framed Red Fuji print with one row of icons |
| ![Aurora: glass app dock over the northern lights](images/aurora.jpg) **Aurora**: a glass dock under the northern lights | ![Drift: app list over a misty coast](images/drift.jpg) **Drift**: the selected app springs forward over a misty coast |

## Install

You need [Command Code](https://commandcode.ai), macOS or Linux, git, Node and Python 3.10+.

```sh
npm i -g command-code
cmd mods add -g aliarain/tv-mod
```

## Use

Start `cmd`, then type `/tv` and what you want to change:

```text
/tv only Netflix and YouTube
```

1. It downloads [CleanFrame](https://github.com/nthnclrk/CleanFrame) v0.9.0 to `~/cleanframe-tv`. This can take a few minutes the first time.
2. Your browser opens a page with all six designs, live. Open one to try it with the arrow keys.
3. Pick a design in Command Code. Type `/tv` again any time to switch.
4. Command Code makes the changes you asked for, then offers to walk you through putting it on your TV.

Command Code asks before it touches files outside your current folder. Run `cmd` inside `~/cleanframe-tv` after the first time to avoid that.

## Questions

**Do I need a TV to try it?** No. Every design runs in your browser.

**Which TVs does it work with?** CleanFrame targets Samsung TVs with Tizen 5.0 or newer. These six designs have been tested in a browser, not yet on a TV. LG webOS, Roku, Android TV and Google TV are not supported.

**Does it replace the Home button?** No. You open it from your TV's app list.

**Is it safe?** Installing your own app needs Samsung's Developer Mode, your own Samsung account and your own certificates, and is at your own risk. `/tv` tells the agent to ask you before every command that contacts the TV.

**Can I add my own design?** Yes. Add an entry to `designs.ts` and its styles to `designs.css`. Each design keeps its own saved settings. Motion turns off when the device asks for reduced motion.

## Credits

Built on [CleanFrame](https://github.com/nthnclrk/CleanFrame) by Nathan Clark (MIT code; its photos, fonts and logos have their own terms). This mod downloads CleanFrame and does not bundle it.

Photos in the screenshots: [Ganapathy Kumar](https://unsplash.com/photos/n4VMQZIkgDg) (Drift) and [Hendrik Morkel](https://unsplash.com/photos/a-green-aurora-bore-over-a-body-of-water-uMHcl-SJ8Ko) (Aurora) on Unsplash, and [Hokusai's Red Fuji](https://www.metmuseum.org/art/collection/search/57007) from The Met (Museum).

Music in the film: "Five" by Michael Ramir C., from [Mixkit](https://mixkit.co/license/#musicFree) under its free licence.

App names and logos belong to their owners. This project is not affiliated with Samsung or any streaming service.
