# Alt

An app for the Even Realities G2 glasses that uses your own computers and the AI plans you already have. The phone stays in your pocket: you tap, swipe or speak.

![Every screen](docs/screens.png)

| Part | What it does |
|---|---|
| **Listen** | Subtitles, short answers and word cards during a class or a meeting, and a note afterwards |
| **T3 Code** | Your coding chats: read, reply, allow or deny |
| **Ask** and **Ask strong** | A quick question, or a slower and better answer that can include a drawing |
| **Maps** | Directions on foot, by car, bike or train, on a quiet street map |
| **Web** | Search and read pages as plain words, or let an AI read them and answer (off until you turn it on) |

The app is called *G2 Hub* on the glasses. "Hey Alt" is the name you can say to give it an order (off until you turn it on).

> A personal project, made for one person's setup. It works on Windows and is not a finished product. It has no link with Even Realities or any other company named here.

## How it fits together

```
glasses  <- Bluetooth ->  phone (app/)  <- Tailscale ->  your computer (relay.mjs)  ->  your AIs
                              |                               |
                              +-> free map services           +-> Tor (only for Private)
```

- `app/`: everything on the lens. `core.mjs` holds the screens with no drawing in it, so it can be tested without glasses.
- `relay.mjs` (kept running by `hub.mjs`): the program on your computer. It only listens on `127.0.0.1`; Tailscale carries it to your phone, and every request needs a key.
- Maps, the web search and Wikipedia work from the phone alone. The rest needs a computer that is on.

## Private

A switch for Maps and Web, off by default.

- Questions go phone -> your computer -> [Tor](https://www.torproject.org/) -> the service, so the service does not see your phone's internet address.
- A place saved as Home or Work is not sent. The phone picks a street corner a few hundred metres away, asks from there, and works out the last bit itself. (Not possible if there is no street around it; and typing your address into the search does send it.)
- If no computer can reach Tor, the phone asks directly, and the screen says **not private**. Home and Work stay behind their corner even then.

What it does **not** do:
- It is not Tor Browser, and nobody outside this project has reviewed it.
- A service still learns where you want to go and roughly where you start. It can tell that questions come from this app.
- An order you speak that the app does not know by itself is sent to an AI to be understood, with any place name in it.
- Some schools and workplaces do not allow Tor. It runs only while Private is in use.
- Some sites refuse Tor. The app then says so and does not try to get around it.
- It does not cover the AIs. What you ask them, AI browsing included, goes to the company that runs the model, and their own web search does not use Tor.

## AI browsing

A switch in Web, off by default. "Hey Alt, browse for ..." then goes to a small agent on your computer. It searches, names up to three pages at a time, your computer fetches them through Tor and hands back only the words, and the agent answers and names the page it used most.

The agent that reads strangers' pages gets the question and nothing else: no notes, no profile. The agents that do see your notes cannot open pages this way.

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

Listen and Ask expect a [Hermes](https://github.com/NousResearch/hermes-agent) agent and a speech model on the computer. Those are not in this repository.

## Checks

`npm test` runs the unit tests. `node verify.mjs` walks through the real app in Even's simulator. `check-private.mjs` records every request the app makes and fails if one that should be private leaves the phone. Other `check-*.mjs` files each try one part.

Not tested here: long use, battery life, and a locked phone.

## Thanks

Maps: [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [Photon](https://photon.komoot.io/), [Valhalla](https://valhalla.github.io/valhalla/), [OpenFreeMap](https://openfreemap.org/), [Overpass](https://overpass-api.de/) and [Transitous](https://transitous.org/). Search: [Mwmbl](https://mwmbl.org/) and [Wikipedia](https://www.wikipedia.org/). These are free services run by volunteers and small teams: please keep the pauses between questions.

## Licence

[Apache 2.0](LICENSE)
