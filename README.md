# Alt

An app for the Even Realities G2 glasses that uses your own computers and the AI plans you already have. The phone stays in your pocket: you tap, swipe or speak.

![Every screen](docs/screens.png)

| Part | What it does |
|---|---|
| **Listen** | Subtitles, short answers and word cards during a class or a meeting, and a note afterwards |
| **T3 Code** | Your coding chats: read, reply, allow or deny |
| **Ask** | One chat, with the AI you pick: a quick one, one that thinks longer, or a strong one that can also draw |
| **Maps** | Directions on foot, by car, bike or train, on a quiet street map |
| **Web** (in Options, by voice, and from Ask) | Real pages with their pictures, or only their words, or let an AI read them and answer (off until you turn it on) |

The app is called *G2 Hub* on the glasses. "Hey Alt" is the name you can say to give it an order (off until you turn it on).

> A personal project, made for one person's setup. It works on Windows and is not a finished product. It has no link with Even Realities or any other company named here.

## How it fits together

```
glasses  <- Bluetooth ->  phone (app/)  <- Tailscale ->  your computer (relay.mjs)  ->  your AIs
                              |                               |
                              +-> free map services           +-> Tor (Private, and web pages)
```

- `app/`: everything on the lens. `core.mjs` holds the screens with no drawing in it, so it can be tested without glasses.
- `relay.mjs` (kept running by `hub.mjs`): the program on your computer. It only listens on `127.0.0.1`; Tailscale carries it to your phone, and every request needs a key.
- Maps, the web search and Wikipedia work from the phone alone. The rest needs a computer that is on.

## Private

A switch for Maps and Web, off by default.

- Questions go phone -> your computer -> [Tor](https://www.torproject.org/) -> the service, so the service does not see your phone's internet address.
- A place saved as Home or Work is not sent. The phone picks a street corner a few hundred metres away, asks from there, and works out the last bit itself. (Not possible if there is no street around it; and typing your address into the search does send it.)
- If no computer can reach Tor, the phone asks directly, and the screen says **not private**. Places with a name stay behind their corner even then.

What it does **not** do:
- It is not Tor Browser, and nobody outside this project has reviewed it.
- A service still learns where you want to go and roughly where you start. It can tell that questions come from this app.
- An order you speak that the app does not know by itself is sent to an AI to be understood, with any place name in it.
- Some schools and workplaces do not allow Tor. It is not running all the time, but it does start with Private **off** too: when you open Web, when a page is opened, and when Ask sends the browsing agent to read one. It stops 20 minutes after the last question. `"tor": false` in `~/.g2-hub/config.json` turns it off for good, and web pages with it.
- Some sites refuse Tor. The app then says so and does not try to get around it.
- It does not cover the AIs. What you ask them, AI browsing included, goes to the company that runs the model, and their own web search does not use Tor.

## Web pages

A page opens as it looks, in shades of green: swipe to scroll, tap for its links and buttons. Your computer opens it in its own copy of Chrome, without a window and with an empty profile, and sends the visible part as a picture (`look.mjs`).

- Everything Chrome loads goes through Tor. `check-look.mjs trap` puts bait on this computer and fails if a page reaches it.
- It runs only while you look at a page. It closes when you leave, and after three minutes without a touch.
- No downloads, sign-ins or forms. It says openly what it is; a site that refuses Tor is shown as words if that works, or not at all.
- Without a computer the phone can still search and read Wikipedia, as words.

## AI browsing

A switch in Web, off by default. "Hey Alt, browse for ..." then goes to a small agent on your computer. It searches, names up to three pages at a time, your computer fetches them through Tor and hands back only the words, and the agent answers and names the page it used most.

The agent that reads strangers' pages gets the question and nothing else: no notes, no profile. The agents that do see your notes never open these pages themselves: Ask can send the browsing agent with a question, and a question that repeats a piece of your notes is stopped.

## Try it

You need Windows, [Node.js](https://nodejs.org/) 26 or newer, and [Tailscale](https://tailscale.com/) on the computer and the phone.

```
cd app
npm install
npx vite build
cd ..
npm test
node setup-hub.mjs laptop MyLaptop
node hub.mjs
node pair.mjs
```

- `setup-hub.mjs` makes this computer's own key in `~/.g2-hub`. Nothing in that folder belongs in a repository.
- `pair.mjs` shows six digits to type on the phone.
- Put `tor.exe` from the Tor Expert Bundle in `~/.g2-hub/tor/` for Private. Check its signature first.
- `node pack-app.mjs` makes the file for Even Hub. Use your own package name in `app/app.json`.

Real pages need Chrome on the computer. Listen and Ask expect a [Hermes](https://github.com/NousResearch/hermes-agent) agent and a speech model on the computer. Those are not in this repository.

## Going back

`node pack-app.mjs` also saves each version in `~/.g2-hub/versions`. `node versions.mjs use 0.1.6` runs an older program on this computer, `use newest` goes forward again; if the chosen one does not start, the one before comes back by itself. `Go back.cmd` asks which version and also puts that app on your Beta.

## Checks

`npm test` runs the unit tests. `node verify.mjs` walks through the real app in Even's simulator. `check-private.mjs` records every request the app makes and fails if one that should be private leaves the phone. Other `check-*.mjs` files each try one part.

Not tested here: long use, battery life, and a locked phone.

## Thanks

Maps: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [Photon](https://photon.komoot.io/), [Valhalla](https://valhalla.github.io/valhalla/), [OpenFreeMap](https://openfreemap.org/), [Overpass](https://overpass-api.de/) and [Transitous](https://transitous.org/). Search: [Mwmbl](https://mwmbl.org/) and [Wikipedia](https://www.wikipedia.org/). These are free services run by volunteers and small teams: please keep the pauses between questions.

## Licence

[Apache 2.0](LICENSE)
