# Alt

An app for the Even Realities G2 glasses. It runs on your own computer, with the AI plan or the local model **you** already have. The phone stays in your pocket: you tap, swipe or speak.

![Listen, Ask, Maps and T3 Code on the glasses](docs/pictures/main.png)

| Part | What it does | Needs |
|---|---|---|
| **Maps** | Directions on foot, by bike, car or train, on a quiet street map | Only the phone |
| **Web** | Search and Wikipedia. Real pages with pictures, or let an AI read them for you | The phone. For real pages and the AI: a computer |
| **Listen** | Subtitles, short answers and word cards in a class or meeting, and a note afterwards | A computer, and an AI of your own |
| **Ask** | One chat, with the AI you pick | A computer, and an AI of your own |
| **Notes** | Read your notes on the lens, and ask about the open one | A computer |
| **T3 Code** | Your coding chats: read, reply, allow or deny | A computer with T3 Code |

**[The guide](GUIDE.md)** shows every part with pictures.

On the glasses the app is called *G2 Hub*. "Hey Alt" is the name you can say to give it an order (off until you turn it on).

**Only want the map?** [Alt Maps](https://github.com/Arnav123-s/alt-maps) is that part as an app of its own: no computer, no AI, no account.

> A personal project, made for one person's setup, and not a finished product. The set-up was tried part by part, never yet on a stranger's computer: [tell us](https://github.com/Arnav123-s/alt/issues) where it gets stuck. No link with Even Realities or any other company named here.

## Set up your computer

Windows 10 or 11. About 15 minutes, most of it waiting.

1. **[Download the ZIP](https://github.com/Arnav123-s/alt/archive/refs/heads/main.zip)**, right-click it, **Extract All**. Put the folder where it can stay.
2. Double-click **Set up**. If Windows warns about an unknown program: **More info**, **Run anyway**.
3. Answer its questions. Enter means yes.

It goes through ten parts, and asks before every download and every change. Close it whenever you like: the next time it only does what is missing.

| Part | What happens |
|---|---|
| Node.js | Windows installs it, if it is not there (26 or newer) |
| Tailscale | The private line between phone and computer. Free for personal use. Sign in to the same account on both |
| Settings | This computer gets a name and a key of its own, in `.g2-hub` in your user folder. You choose the folder for your notes |
| The app | Is built here, from about 60 MB of parts |
| Address | Only your own devices can open it, never the internet |
| Start | It starts by itself when you sign in to Windows |
| Your AI | See below. You can skip it |
| Hearing | Speech to text on your own computer: 57 MB, or 464 MB for hard words. English only. You can skip it |
| Private | Optional: Tor, and Chrome for real web pages |
| Phone | Shows the code to scan |

`node setup.mjs check` only looks and changes nothing.

### Your own AI, or a local model

Ask and Listen use [Hermes Agent](https://github.com/NousResearch/hermes-agent), a free program. Set up offers to install it. Then:

1. Open Hermes and sign in to the AI you have, paste its key, or point it at a model on your own computer.
2. Pick the model there, and start **Set up** again. It makes two small helpers on it. They can search the web and nothing else: no files, no programs.

Everything you ask then goes to **your** account, and counts there. Nothing here is paid for or seen by us.

- **A local model** must answer fast to be useful: in Listen you want the first words within seconds. On a laptop with a 4 GB graphics card we waited one to two and a half minutes. Hermes also asks for a model that can hold at least 64,000 pieces of text.
- **More than one AI:** in `config.json` in the `.g2-hub` folder:

```json
"ai": "own", "aiName": "My AI",
"models": [{ "id": "second", "name": "Second", "model": "provider:model" }],
"strong": { "name": "Strong", "model": "provider:model", "perDay": 10 }
```

`strong` is for an expensive one: it stops after so many questions a day. The names of providers and models are the ones Hermes shows.

## Put it on your glasses

**To try it:** in the Even app, open **Hardware** and turn on **Enable Developer Mode**. Then **Even Hub**, **Scan QR**, and scan the square that Set up (or **Add phone**) shows. Turn on Tailscale on the phone, and type the six digits. Keep the phone unlocked with the page open.

**To keep it**, also with the phone locked, make it an app of your own at Even. That is free. In the folder, in a terminal:

```
node pack-app.mjs
evenhub login
evenhub create G2-Hub.ehpk --name "My Alt" --tagline "My own AI on my glasses" --icon app/icon.png
evenhub testers add you@example.com
evenhub promote 0.1.14 --to beta
```

Before the first line, add `"packageId": "com.yourname.alt"` to `config.json` (small letters and digits). Use the version that `app/app.json` names. Accept Even's email, then in the Even app: **Me**, **Beta tester**, **Install**.

## If something is wrong

| You see | Do |
|---|---|
| "... off" on the glasses | Is that computer awake and signed in? Is Tailscale on, on the phone too? |
| Set up stops at Tailscale | Open the page it names and press **Enable HTTPS** |
| Nothing works any more | Double-click **Stop G2 Hub**, then **Start G2 Hub** |
| A new version is worse | Double-click **Go back** |
| You want it gone | **Stop G2 Hub**, delete the task *G2 Hub* in Windows' Task Scheduler, `tailscale serve --https=8443 off`, and delete this folder and `.g2-hub` |

## What goes where

```
glasses  <- Bluetooth ->  phone  <- Tailscale ->  your computer  ->  your AI
                            |                          |
                            +-> free map services      +-> Tor (Private, and web pages)
```

- **Sound** is turned into words on your computer and never leaves it. It is not saved.
- **The words** go to the AI you chose, under that company's rules.
- **Maps** sends your position and the place you look for to free map services, only while you use it.
- Your computer's program only listens to itself (`127.0.0.1`). Tailscale carries it to your phone, and every request needs a key.

### Private

A switch for Maps and Web, off by default. Questions then go through your computer and [Tor](https://www.torproject.org/), so the map services do not see your phone's internet address. A place saved as Home is never sent: the phone asks from a street corner a few hundred metres away and works out the last bit itself. If no computer can reach Tor, the phone asks directly and the screen says **not private**.

What it does **not** do:
- It is not Tor Browser, and nobody outside this project has reviewed it.
- A service still learns where you want to go and roughly where you start. If you type your address into the search, it is sent.
- It does not cover the AIs. An order the app does not know by itself goes to an AI to be understood, with any place name in it.
- **Some schools and workplaces do not allow Tor.** It also starts with Private off: when you open Web or a page, or when Ask has a page read. `"tor": false` in `config.json` turns it off for good, and real web pages with it. Get `tor.exe` from the Tor Expert Bundle, check its signature, and put it in `.g2-hub\tor`.

### Web pages and AI browsing

A page opens in its own copy of Chrome on your computer, without a window, with an empty profile, through Tor, only while you look. No downloads, sign-ins or forms. Sites that refuse Tor are not tricked.

The agent that reads strangers' pages gets the question and nothing else: no notes, no profile. The agents that see your notes never open these pages themselves.

## For developers

- `app/`: everything on the lens. `core.mjs` holds the screens with no drawing in it, so it can be tested without glasses.
- `relay.mjs`, kept running by `hub.mjs`: the program on your computer. `setup.mjs`: the set-up. `minds.mjs`: which AIs there are. `hermes.mjs`: the link to them.
- Linux: `node setup.mjs` too. Tried on Ubuntu, less than on Windows.
- `npm test` runs the unit tests, among them thousands of random touches. `node verify.mjs` walks through the real app in Even's simulator. Each `check-*.mjs` tries one part; `check-private.mjs` records every request and fails if a private one leaves the phone.
- Not tested: long use, battery life, and a locked phone.
- Real glasses so far: one pair.

## Thanks

Maps: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [OpenMapTiles](https://www.openmaptiles.org/), [Photon](https://photon.komoot.io/), [Valhalla](https://valhalla.github.io/valhalla/), [OpenFreeMap](https://openfreemap.org/), [Overpass](https://overpass-api.de/) and [Transitous](https://transitous.org/). Search: [Mwmbl](https://mwmbl.org/) and [Wikipedia](https://www.wikipedia.org/). Hearing: [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). Volunteers and small teams run these for free: please keep the pauses between questions.

## Licence

[Apache 2.0](LICENSE)
