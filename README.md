# tv-mod: custom home screens for Samsung The Frame, Android TV and Google TV

Replace your TV's cluttered, ad-filled home screen with a clean one of your own. `tv-mod` is a [Command Code](https://commandcode.ai) mod: type `/tv`, pick one of six designs, and it finds your Samsung (Tizen), Android TV or Google TV, connects to it and installs your new home screen.

<a href="https://github.com/aliarain/tv-mod/raw/main/images/tv-mod.mp4"><img src="images/tv-mod.gif" width="100%" alt="Typing /tv on a framed Samsung TV, then six custom home screens one after another"></a>

[Download the 15-second film with sound](https://github.com/aliarain/tv-mod/raw/main/images/tv-mod.mp4) (3 MB)

## Six TV home screen designs

| | |
| --- | --- |
| ![Marquee: dark Samsung TV launcher with large outlined app names and the selected app in orange](images/marquee.jpg) **Marquee**: huge outlined names; the selected logo and name fill with orange | ![Paper: light, minimal TV home screen with a numbered list of apps in a serif typeface](images/paper.jpg) **Paper**: a light, numbered list in a book typeface |
| ![Ember: dark TV home screen with a warm glow behind the selected app](images/ember.jpg) **Ember**: a warm glow follows your selection | ![Museum: Samsung Frame home screen with Hokusai's Red Fuji in a paper-coloured frame](images/museum.jpg) **Museum**: a framed Red Fuji print with one row of icons |
| ![Aurora: glass app dock over the northern lights](images/aurora.jpg) **Aurora**: a glass dock under the northern lights | ![Drift: app list over a misty coast](images/drift.jpg) **Drift**: the selected app springs forward over a misty coast |

## Install

You need [Command Code](https://commandcode.ai), macOS or Linux, git, OpenSSL and Python 3.10+. You do not need Tizen Studio.

```sh
npm i -g command-code
cmd mods add -g aliarain/tv-mod
```

## Use

Start `cmd`, then type:

```text
/tv
```

1. It downloads [CleanFrame](https://github.com/nthnclrk/CleanFrame) v0.9.0 to `~/cleanframe-tv`. This can take a few minutes the first time.
2. Your browser opens a page with all six designs, live. Open one to try it with the arrow keys.
3. Pick a design in Command Code, then choose **Put it on my TV**.
4. It does the rest and shows `TV ✓` with your TV's name in the status row when it is done.

To change a design first, say what you want: `/tv only Netflix and YouTube`. When you are happy, type `/tv install`. Use `/tv install` for later updates too.

### Samsung: what it does, and what only you can do

`/tv` finds the TV on your Wi-Fi, gets Samsung's connection tool from Samsung's server and checks it, connects, makes your certificates, then builds, signs, installs and opens the app.

Samsung leaves two steps to you, once:

1. **Turn on Developer Mode on the TV.** Open Apps, then App Settings, press 1 2 3 4 5 on the remote, turn Developer Mode on and enter the Host PC IP that `/tv` shows you. Then unplug the TV for 10 seconds and turn it back on.
2. **Sign in to your Samsung account** on Samsung's own page, which `/tv` opens. It never sees your password.

### Android TV and Google TV

`/tv` connects with Google's own `adb` tool (it downloads it from Google if you don't have it), installs a small home screen app with your design, and can turn off a few promo apps. It asks before each of these.

1. **Turn on debugging on the TV, once.** In Settings, open About and press OK on the build number 7 times. Then turn on USB debugging or Wireless debugging in Developer options. `/tv` walks you through it.
2. **Say yes on the TV** when it asks whether to allow your computer.
3. **Choose whether the Home button opens it.** On Google TV that means turning Google's own home screen off.

Turned-off apps are not deleted. Type `/tv undo` to put the old home screen and those apps back.

**PlayStation, Xbox and other HDMI devices show up by themselves**, with their name and logo, first in your list. Turn on HDMI-CEC on the TV and the console (on a PS5: Settings, System, HDMI, Enable HDMI Device Link). Samsung TVs only tell apps which port is in use, not what is plugged in, so there you name the port yourself under Inputs.

The app has no internet permission, so it cannot send anything anywhere. Its source is in `android/`.

### If something goes wrong

| What you see | What to do |
| --- | --- |
| No TV found | Turn the TV on, not in Art Mode, on the same Wi-Fi. On a Mac, allow your terminal in System Settings, Privacy & Security, Local Network. |
| The TV only lets another address in | Enter the Host PC IP that `/tv` shows, then unplug the TV for 10 seconds. |
| An older copy signed by someone else is on the TV | Delete CleanFrame from the TV's app list, then type `/tv install`. |

Command Code asks before it touches files outside your current folder. Run `cmd` inside `~/cleanframe-tv` after the first time to avoid that.

## Questions

**Do I need a TV to try it?** No. Every design runs in your browser.

**Which TVs does it work with?** CleanFrame targets Samsung TVs with Tizen 5.0 or newer. The six designs and the automatic install have been tested in a browser and with a simulated TV, not yet on a real one. If you try it, please [open an issue](https://github.com/aliarain/tv-mod/issues) with your TV model. Android TV and Google TV need Android 8 or newer, and have also only been tested with a simulated TV. Fire TV, LG webOS and Roku are not supported.

**Does it replace the Home button?** On Android TV and Google TV, if you say yes. On Samsung, no: you open it from your TV's app list.

**Is it safe?** On Android TV, turn debugging off again when you are done. On Samsung, installing your own app needs Samsung's Developer Mode, your own Samsung account and your own certificates, and is at your own risk. `/tv` asks before it contacts your TV. Your certificates stay on your computer in `~/cleanframe-tv/.local`; keep that folder private. Samsung receives your TV's device ID, because the certificate is made for that one TV.

**Can I add my own design?** Yes. Add an entry to `designs.ts` and its styles to `designs.css`. Each design keeps its own saved settings. Motion turns off when the device asks for reduced motion.

## Credits

Built on [CleanFrame](https://github.com/nthnclrk/CleanFrame) by Nathan Clark (MIT code; its photos, fonts and logos have their own terms). This mod downloads CleanFrame and does not bundle it. The certificate and signing steps follow Samsung's open source [tizen-agent-skills](https://github.com/Samsung/tizen-agent-skills) (Apache-2.0). What is safe to turn off on Google TV comes from [tv-home](https://github.com/mihirgupta0900/tv-home) (MIT).

Photos in the screenshots: [Ganapathy Kumar](https://unsplash.com/photos/n4VMQZIkgDg) (Drift) and [Hendrik Morkel](https://unsplash.com/photos/a-green-aurora-bore-over-a-body-of-water-uMHcl-SJ8Ko) (Aurora) on Unsplash, and [Hokusai's Red Fuji](https://www.metmuseum.org/art/collection/search/57007) from The Met (Museum).

Music in the film: "Five" by Michael Ramir C., from [Mixkit](https://mixkit.co/license/#musicFree) under its free licence.

App names and logos belong to their owners. This project is not affiliated with Samsung, Google, Sony or any streaming service.
